// THIRD PARTY IMPORTS
import { BadRequestException, Injectable } from '@nestjs/common';
import { nanoid } from 'nanoid';
import {
  DocumentSnapshot,
  Firestore,
  Query as FirestoreQuery,
  Transaction,
} from 'firebase-admin/firestore';

// INNER IMPORTS
import { FirebaseService } from '../../firebase/firebase.service';
import { CreateUserDto, UpdateUserDto } from '../dto';

import { Query as Iquery } from 'src/shared/interfaces';

type UserRecord = Record<string, any>;
type UserFilter = Record<string, unknown>;

@Injectable()
export class UserService {
  private readonly usersCollection = 'webUsers';
  private readonly emailsCollection = 'webUserEmails';

  constructor(private readonly firebaseService: FirebaseService) {}

  normalizeEmail(email: string): string {
    return String(email || '')
      .trim()
      .toLowerCase();
  }

  toPublicUser(user: any) {
    if (!user) return user;
    const value = typeof user.toObject === 'function' ? user.toObject() : user;
    const publicUser = { ...value };
    delete publicUser.password;
    delete publicUser.deleted_by;
    delete publicUser.deleted_at;
    return publicUser;
  }

  async findOne(queryObj: any = {}): Promise<UserRecord | undefined> {
    const normalizedQuery = { ...queryObj };
    if (normalizedQuery.email) {
      normalizedQuery.email = this.normalizeEmail(normalizedQuery.email);
    }

    const firestore = this.firebaseService.getFirestore();
    const snapshot = await this.findUserSnapshot(firestore, normalizedQuery);
    return snapshot?.data() as UserRecord | undefined;
  }

  async createUser(user: CreateUserDto) {
    const email = this.normalizeEmail(user.email);
    const firestore = this.firebaseService.getFirestore();
    const uid = nanoid();
    const userRef = firestore.collection(this.usersCollection).doc(uid);
    const emailRef = firestore.collection(this.emailsCollection).doc(email);
    const userData = { ...user } as Record<string, any>;
    delete userData.newPassword;
    const payload: any = this.withoutUndefined({
      ...userData,
      active: userData.active ?? true,
      isPro: false,
      proExpiresAt: null,
      plan: null,
      deleted_by: userData.deleted_by ?? null,
      deleted_at: userData.deleted_at ?? null,
      email,
      uid,
    });

    await firestore.runTransaction(async (transaction) => {
      const emailReservation = await transaction.get(emailRef);
      if (emailReservation.exists) {
        throw this.emailAlreadyExists();
      }

      transaction.create(userRef, payload);
      transaction.create(emailRef, { uid });
    });

    return payload;
  }

  async updateUser(payload: UpdateUserDto, filter = {}) {
    const firestore = this.firebaseService.getFirestore();
    const normalizedFilter: UserFilter = { ...filter };
    if (normalizedFilter.email) {
      normalizedFilter.email = this.normalizeEmail(
        String(normalizedFilter.email),
      );
    }
    const update = this.withoutUndefined({ ...payload });
    const changesEmail = Object.prototype.hasOwnProperty.call(update, 'email');
    if (changesEmail) {
      update.email = this.normalizeEmail(String(update.email || ''));
      if (!update.email) {
        throw new BadRequestException({ message: 'Email is required' });
      }
    }

    return firestore.runTransaction(async (transaction) => {
      const userSnapshot = await this.findUserSnapshot(
        firestore,
        normalizedFilter,
        transaction,
      );
      if (!userSnapshot?.exists) return null;

      const currentUser = userSnapshot.data() as UserRecord;
      const uid = String(currentUser.uid || userSnapshot.id);
      const userRef = firestore.collection(this.usersCollection).doc(uid);
      const oldEmail = this.normalizeEmail(currentUser.email || '');
      const newEmail = changesEmail ? String(update.email) : oldEmail;
      const emailChanged = changesEmail && oldEmail !== newEmail;
      const emailRef = firestore
        .collection(this.emailsCollection)
        .doc(newEmail);
      const oldEmailRef = firestore
        .collection(this.emailsCollection)
        .doc(oldEmail);

      let newEmailReservation: DocumentSnapshot | undefined;
      let oldEmailReservation: DocumentSnapshot | undefined;
      if (changesEmail) {
        newEmailReservation = await transaction.get(emailRef);
      }
      if (emailChanged) {
        oldEmailReservation = await transaction.get(oldEmailRef);
      }

      if (
        changesEmail &&
        newEmailReservation?.exists &&
        newEmailReservation.data()?.uid !== uid
      ) {
        throw this.emailAlreadyExists();
      }

      transaction.update(userRef, update);
      if (changesEmail) {
        transaction.set(emailRef, { uid });
      }
      if (
        emailChanged &&
        oldEmailReservation?.exists &&
        oldEmailReservation.data()?.uid === uid
      ) {
        transaction.delete(oldEmailRef);
      }

      return { ...currentUser, ...update };
    });
  }

  async getAllUsers(query: Iquery = {}) {
    const firestore = this.firebaseService.getFirestore();
    const users = firestore.collection(this.usersCollection);
    const filters: UserFilter = {};

    if (query.uid !== undefined) filters.uid = query.uid;
    if (query.email !== undefined) {
      filters.email = Array.isArray(query.email)
        ? query.email.map((email) => this.normalizeEmail(email))
        : this.normalizeEmail(query.email);
    }
    if (query.name !== undefined) filters.name = query.name;
    if (typeof query.active === 'boolean') filters.active = query.active;

    const emptyArrayFilter = Object.values(filters).some(
      (value) => Array.isArray(value) && value.length === 0,
    );
    if (emptyArrayFilter) return [];

    let firestoreQuery: FirestoreQuery = users;
    for (const [field, value] of Object.entries(filters)) {
      if (Array.isArray(value)) {
        if (value.length > 30) break;
        firestoreQuery = firestoreQuery.where(field, 'in', value);
      } else {
        firestoreQuery = firestoreQuery.where(field, '==', value);
      }
      break;
    }

    const snapshot = await firestoreQuery.get();
    return snapshot.docs
      .map((document) => document.data() as UserRecord)
      .filter((user) => this.matchesFilter(user, filters))
      .map((user) => this.toPublicUser(user));
  }

  private async findUserSnapshot(
    firestore: Firestore,
    filter: UserFilter,
    transaction?: Transaction,
  ): Promise<DocumentSnapshot | undefined> {
    const users = firestore.collection(this.usersCollection);
    const readDocument = (reference: ReturnType<typeof users.doc>) =>
      transaction ? transaction.get(reference) : reference.get();

    if (typeof filter.uid === 'string' && filter.uid) {
      const snapshot = await readDocument(users.doc(filter.uid));
      return snapshot.exists &&
        this.matchesFilter(snapshot.data() || {}, filter)
        ? snapshot
        : undefined;
    }

    if (typeof filter.email === 'string' && filter.email) {
      const emailSnapshot = await readDocument(
        firestore.collection(this.emailsCollection).doc(filter.email),
      );
      const uid = emailSnapshot.data()?.uid;
      if (!uid) return undefined;
      const snapshot = await readDocument(users.doc(String(uid)));
      return snapshot.exists &&
        this.matchesFilter(snapshot.data() || {}, filter)
        ? snapshot
        : undefined;
    }

    const [field, value] =
      Object.entries(filter).find(([, item]) => item !== undefined) || [];
    let query: FirestoreQuery = users;
    if (field) {
      if (Array.isArray(value)) {
        if (value.length === 0) return undefined;
        if (value.length > 30) {
          const snapshot = transaction
            ? await transaction.get(users)
            : await users.get();
          return snapshot.docs.find((document) =>
            this.matchesFilter(document.data(), filter),
          );
        }
        query = query.where(field, 'in', value);
      } else {
        query = query.where(field, '==', value);
      }
    }

    const snapshot = transaction
      ? await transaction.get(query)
      : await query.get();
    return snapshot.docs.find((document) =>
      this.matchesFilter(document.data(), filter),
    );
  }

  private matchesFilter(user: UserRecord, filter: UserFilter): boolean {
    return Object.entries(filter).every(([field, expected]) => {
      if (expected === undefined) return true;
      const actual = user[field];
      return Array.isArray(expected)
        ? expected.includes(actual)
        : actual === expected;
    });
  }

  private withoutUndefined<T extends UserRecord>(value: T): T {
    return Object.fromEntries(
      Object.entries(value).filter(([, item]) => item !== undefined),
    ) as T;
  }

  private emailAlreadyExists(): BadRequestException {
    return new BadRequestException({
      message: 'User with given email already exists',
    });
  }
}
