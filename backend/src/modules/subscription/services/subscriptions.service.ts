import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { nanoid } from 'nanoid';
import { FirebaseService } from 'src/modules/firebase/firebase.service';
import { Query } from 'src/shared/interfaces';
import { CreateSubscriptionDto, UpdateSubscriptionDto } from '../dto';
import { AdminPricingListQueryDto } from '../dto/admin-pricing.dto';

const COLLECTION = 'webSubscriptions';
const SLUG_INDEX = 'webSubscriptionSlugIndex';
const SCAN_LIMIT = 5000;

@Injectable()
export class SubscriptionService {
  constructor(private readonly firebaseService: FirebaseService) {}

  async createSubscription(payload: CreateSubscriptionDto) {
    const uid = nanoid();
    const now = new Date();
    const data = {
      ...payload,
      uid,
      price: payload.price ?? 0,
      currency: payload.currency || 'MWK',
      active: payload.active ?? true,
      deleted_at: payload.deleted_at ?? null,
      deleted_by: payload.deleted_by ?? null,
      createdAt: now,
      updatedAt: now,
    };
    const firestore = this.firebaseService.getFirestore();
    const packageRef = firestore.collection(COLLECTION).doc(uid);
    if (data.slug !== undefined && data.slug !== null) {
      const slug = this.normalizeLegacySlug(data.slug);
      data.slug = slug;
      await firestore.runTransaction(async (transaction) => {
        const slugRef = this.slugIndexRef(slug);
        const existing = await transaction.get(slugRef);
        if (existing.exists) {
          throw new ConflictException('pricing package slug already exists');
        }
        transaction.create(slugRef, { uid });
        transaction.create(packageRef, data);
      });
    } else {
      await packageRef.set(data);
    }
    return data;
  }

  async getAllSubscriptions(query: Query) {
    const docs = query.uid
      ? await this.getByUids(query.uid)
      : (await this.scan()).docs;
    return docs
      .filter((item) => {
        if (query.uid && !this.asArray(query.uid).includes(item.uid))
          return false;
        if (typeof query.active === 'boolean' && item.active !== query.active)
          return false;
        if (query.name && !this.asArray(query.name).includes(item.name))
          return false;
        if (
          query.minPrice !== null &&
          query.minPrice !== undefined &&
          item.price < Number(query.minPrice)
        )
          return false;
        if (
          query.maxPrice !== null &&
          query.maxPrice !== undefined &&
          item.price > Number(query.maxPrice)
        )
          return false;
        return true;
      })
      .map((item) => this.serialize(item));
  }

  getParsedQuery(query: Query) {
    let {
      name,
      uid,
      active = true,
      minPrice = null,
      maxPrice = null,
      count,
    } = query;
    active = [true, 'true'].includes(active);
    uid = uid ? (Array.isArray(uid) ? uid : [uid]) : null;
    name = name ? (Array.isArray(name) ? name : [name]) : null;
    minPrice = minPrice !== null && !isNaN(minPrice) ? Number(minPrice) : null;
    maxPrice = maxPrice !== null && !isNaN(maxPrice) ? Number(maxPrice) : null;
    count = [true, 'true'].includes(count) ? count : null;

    return { name, minPrice, maxPrice, uid, active, count };
  }

  async editSubscriptions(
    filter: Record<string, any> = {},
    payload: UpdateSubscriptionDto = {},
  ) {
    const uid = typeof filter.uid === 'string' ? filter.uid : undefined;
    const current = uid
      ? await this.getByUid(uid)
      : (await this.scan()).docs.find((item) =>
          Object.entries(filter).every(([key, value]) => item[key] === value),
        );
    if (!current) return null;
    const firestore = this.firebaseService.getFirestore();
    const packageRef = firestore.collection(COLLECTION).doc(current.uid);
    const requestedSlug =
      payload.slug !== undefined
        ? this.normalizeLegacySlug(payload.slug)
        : current.slug;
    let updated: Record<string, any> | undefined;
    await firestore.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(packageRef);
      if (!snapshot.exists) return;
      const latest = snapshot.data();
      if (
        !Object.entries(filter).every(([key, value]) => latest[key] === value)
      )
        return;
      if (requestedSlug !== undefined && requestedSlug !== latest.slug) {
        const slugRef = this.slugIndexRef(requestedSlug);
        const existing = await transaction.get(slugRef);
        if (existing.exists && existing.data()?.uid !== latest.uid) {
          throw new ConflictException('pricing package slug already exists');
        }
        transaction.set(slugRef, { uid: latest.uid });
        if (latest.slug !== undefined && latest.slug !== null) {
          transaction.delete(this.slugIndexRef(latest.slug));
        }
      }
      updated = {
        ...latest,
        ...payload,
        uid: latest.uid,
        updatedAt: new Date(),
      };
      if (requestedSlug !== undefined) {
        updated.slug = requestedSlug;
      } else if (latest.slug === undefined) {
        delete updated.slug;
      } else {
        updated.slug = latest.slug;
      }
      transaction.set(packageRef, updated);
    });
    return updated ? this.serialize(updated) : null;
  }

  async listAdmin(query: AdminPricingListQueryDto) {
    const scan = await this.scan();
    const filtered = scan.docs.filter((item) => {
      if (!query.includeDeleted && item.deleted_at != null) return false;
      if (query.active !== undefined && item.active !== query.active)
        return false;
      if (query.search) {
        const search = query.search.toLocaleLowerCase();
        if (
          !String(item.name || '')
            .toLocaleLowerCase()
            .includes(search) &&
          !String(item.slug || '')
            .toLocaleLowerCase()
            .includes(search)
        )
          return false;
      }
      return true;
    });
    const sortFields = new Set([
      'name',
      'price',
      'duration',
      'sortOrder',
      'createdAt',
      'updatedAt',
    ]);
    const sortField = sortFields.has(query.sort) ? query.sort : 'sortOrder';
    const direction = query.order === 'desc' ? -1 : 1;
    filtered.sort(
      (a, b) =>
        this.compare(a[sortField], b[sortField]) * direction ||
        String(a.uid).localeCompare(String(b.uid)),
    );
    const skip = (query.page - 1) * query.perPage;
    return {
      subscriptions: filtered
        .slice(skip, skip + query.perPage)
        .map((item) => this.serialize(item)),
      count: filtered.length,
      page: query.page,
      perPage: query.perPage,
      ...(scan.truncated ? { truncated: true } : {}),
    };
  }

  async findAdmin(uid: string) {
    const subscription = await this.getByUid(uid);
    if (!subscription) throw new NotFoundException('pricing package not found');
    return this.serialize(subscription);
  }

  async createAdmin(payload: CreateSubscriptionDto, actorUid: string) {
    const slug = this.normalizeSlug(payload.slug || payload.name);
    const uid = `pkg_${nanoid(14)}`;
    const now = new Date();
    const data = {
      ...payload,
      uid,
      slug,
      created_by: actorUid,
      currency: payload.currency || 'MWK',
      price: payload.price ?? 0,
      sortOrder: payload.sortOrder ?? 0,
      active: payload.active ?? true,
      deleted_at: null,
      deleted_by: null,
      createdAt: now,
      updatedAt: now,
    };
    const firestore = this.firebaseService.getFirestore();
    const packageRef = firestore.collection(COLLECTION).doc(uid);
    const slugRef = this.slugIndexRef(slug);
    await firestore.runTransaction(async (transaction) => {
      const existing = await transaction.get(slugRef);
      if (existing.exists)
        throw new ConflictException('pricing package slug already exists');
      transaction.create(slugRef, { uid });
      transaction.create(packageRef, data);
    });
    return data;
  }

  async updateAdmin(
    uid: string,
    payload: UpdateSubscriptionDto,
    actorUid: string,
  ) {
    const firestore = this.firebaseService.getFirestore();
    const packageRef = firestore.collection(COLLECTION).doc(uid);
    const nextSlug = payload.slug
      ? this.normalizeSlug(payload.slug)
      : undefined;
    let result: Record<string, any> | undefined;
    await firestore.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(packageRef);
      if (!snapshot.exists)
        throw new NotFoundException('pricing package not found');
      const current = snapshot.data();
      const slug = nextSlug || current.slug;
      if (slug !== current.slug) {
        const nextSlugRef = this.slugIndexRef(slug);
        const existing = await transaction.get(nextSlugRef);
        if (existing.exists && existing.data()?.uid !== uid) {
          throw new ConflictException('pricing package slug already exists');
        }
        transaction.set(nextSlugRef, { uid });
        if (current.slug !== undefined && current.slug !== null) {
          transaction.delete(this.slugIndexRef(current.slug));
        }
      }
      result = {
        ...current,
        ...payload,
        slug,
        created_by: current.created_by,
        updated_by: actorUid,
        updatedAt: new Date(),
      };
      transaction.set(packageRef, result);
    });
    return this.serialize(result);
  }

  async setActive(uid: string, active: boolean, actorUid: string) {
    const updated = await this.updateExisting(uid, {
      active,
      updated_by: actorUid,
    });
    return this.serialize(updated);
  }

  async softDelete(uid: string, actorUid: string) {
    const updated = await this.updateExisting(uid, {
      active: false,
      deleted_at: new Date(),
      deleted_by: actorUid,
    });
    return this.serialize(updated);
  }

  private async updateExisting(uid: string, update: Record<string, unknown>) {
    const ref = this.collection().doc(uid);
    const snapshot = await ref.get();
    if (!snapshot.exists)
      throw new NotFoundException('pricing package not found');
    const updated = { ...snapshot.data(), ...update, updatedAt: new Date() };
    await ref.set(updated);
    return updated;
  }

  private async getByUid(uid: string) {
    const snapshot = await this.collection().doc(uid).get();
    return snapshot.exists ? snapshot.data() : null;
  }

  private async getByUids(value: unknown) {
    const uids = this.asArray(value).filter(
      (uid): uid is string => typeof uid === 'string',
    );
    const snapshots = await Promise.all(
      uids.slice(0, SCAN_LIMIT).map((uid) => this.collection().doc(uid).get()),
    );
    return snapshots
      .filter((snapshot) => snapshot.exists)
      .map((snapshot) => snapshot.data());
  }

  private async scan() {
    const snapshot = await this.collection()
      .limit(SCAN_LIMIT + 1)
      .get();
    const truncated = snapshot.size > SCAN_LIMIT;
    return {
      docs: snapshot.docs.slice(0, SCAN_LIMIT).map((doc) => doc.data()),
      truncated,
    };
  }

  private collection() {
    return this.firebaseService.getFirestore().collection(COLLECTION);
  }

  private serialize<T>(value: T): T {
    return this.firebaseService.serializeFirestoreData(value) as T;
  }

  private asArray(value: unknown): any[] {
    return Array.isArray(value) ? value : [value];
  }

  private compare(left: any, right: any) {
    if (left == null && right == null) return 0;
    if (left == null) return -1;
    if (right == null) return 1;
    const leftValue = this.comparableValue(left);
    const rightValue = this.comparableValue(right);
    if (typeof leftValue === 'number' && typeof rightValue === 'number') {
      return leftValue - rightValue;
    }
    return String(leftValue).localeCompare(String(rightValue));
  }

  private comparableValue(value: any) {
    if (value instanceof Date) return value.getTime();
    if (typeof value?.toDate === 'function') return value.toDate().getTime();
    return value;
  }

  private slugIndexRef(slug: string) {
    return this.firebaseService
      .getFirestore()
      .collection(SLUG_INDEX)
      .doc(`slug_${Buffer.from(slug).toString('base64url')}`);
  }

  private normalizeLegacySlug(value: string) {
    return String(value || '')
      .trim()
      .toLowerCase();
  }

  private normalizeSlug(value: string) {
    return (
      String(value || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'package'
    );
  }
}
