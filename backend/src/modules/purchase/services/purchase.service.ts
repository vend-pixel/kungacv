// THIRD PARTY IMPORTS
import { BadRequestException, Injectable } from '@nestjs/common';

import { nanoid } from 'nanoid';

// INNER IMPORTS
import { FirebaseService } from 'src/modules/firebase/firebase.service';

import { Query as IQuery } from 'src/shared/interfaces';
import { PurchaseDto, UpdatePurchaseDto } from '../dto';
import { PURCHASE_ENUM } from 'src/shared/constants';

const PURCHASE_COLLECTION = 'webPurchases';
const PURCHASE_SCAN_LIMIT = 5000;
const UPDATE_FIELDS = new Set([
  'purchase_valid_till',
  'purchase_valid_days',
  'price',
  'purchased_date',
  'purchase_valid_forever',
  'active',
]);

@Injectable()
export class PurchaseService {
  constructor(private readonly firebaseService: FirebaseService) {}

  private get purchaseCollection() {
    return this.firebaseService.getFirestore().collection(PURCHASE_COLLECTION);
  }

  async getPurchases(query: IQuery, user: any = {}) {
    if (user?.role !== 'admin') {
      if (!user?.uid) return [];
      query = { ...query, user_uid: [user.uid] };
    }

    let docs: any[];
    if (query.uid) {
      const uids = Array.isArray(query.uid) ? query.uid : [query.uid];
      if (
        uids.some((uid) => typeof uid !== 'string' || !uid || uid.includes('/'))
      ) {
        throw new BadRequestException('invalid purchase uid filter');
      }
      if (uids.length > PURCHASE_SCAN_LIMIT) {
        throw new BadRequestException(
          `purchase query exceeds the ${PURCHASE_SCAN_LIMIT} record scan limit; refine the uid filter`,
        );
      }
      const snapshots = await Promise.all(
        uids.map((uid) => this.purchaseCollection.doc(uid).get()),
      );
      docs = snapshots.filter((snapshot) => snapshot.exists);
    } else {
      let firestoreQuery: any = this.purchaseCollection;
      if (typeof query.active === 'boolean') {
        firestoreQuery = firestoreQuery.where('active', '==', query.active);
      }

      const userUids = query.user_uid
        ? Array.isArray(query.user_uid)
          ? query.user_uid.filter(Boolean)
          : [query.user_uid]
        : [];
      if (userUids.length > 1) {
        throw new BadRequestException(
          'purchase queries support one user_uid filter at a time',
        );
      }
      if (userUids.length === 1) {
        firestoreQuery = firestoreQuery.where('user_uid', '==', userUids[0]);
      }
      if (query.purchase_uid) {
        firestoreQuery = firestoreQuery.where(
          'purchase_uid',
          '==',
          query.purchase_uid,
        );
      }

      const snapshot = await firestoreQuery
        .limit(PURCHASE_SCAN_LIMIT + 1)
        .get();
      if (snapshot.docs.length > PURCHASE_SCAN_LIMIT) {
        throw new BadRequestException(
          `purchase query exceeds the ${PURCHASE_SCAN_LIMIT} record scan limit; refine the filters`,
        );
      }
      docs = snapshot.docs;
    }

    let purchases = docs
      .map((doc) => ({ ...doc.data(), uid: doc.data()?.uid || doc.id }))
      .filter((purchase) => {
        if (query.active !== undefined && purchase.active !== query.active) {
          return false;
        }
        if (
          query.purchase_uid &&
          purchase.purchase_uid !== query.purchase_uid
        ) {
          return false;
        }

        if (query.user_uid) {
          const userUids = Array.isArray(query.user_uid)
            ? query.user_uid
            : [query.user_uid];
          if (!userUids.includes(purchase.user_uid)) return false;
        }
        return true;
      });

    if (query.uid) {
      const uids = Array.isArray(query.uid) ? query.uid : [query.uid];
      purchases = purchases.filter((purchase) => uids.includes(purchase.uid));
    }

    if (
      query.populate_purchase_data &&
      query.purchase_type === 'subscription'
    ) {
      const purchaseUids = [
        ...new Set(
          purchases.map((purchase) => purchase.purchase_uid).filter(Boolean),
        ),
      ];
      const subscriptionSnapshots = purchaseUids.length
        ? await Promise.all(
            purchaseUids.map((uid) =>
              this.firebaseService
                .getFirestore()
                .collection('webSubscriptions')
                .doc(uid)
                .get(),
            ),
          )
        : [];
      const subscriptions = subscriptionSnapshots
        .filter((snapshot) => snapshot.exists)
        .map((snapshot) => ({ ...snapshot.data(), uid: snapshot.id }));
      const byUid = new Map<string, any[]>();
      for (const subscription of subscriptions as any[]) {
        const entries = byUid.get(subscription.uid) || [];
        entries.push(subscription);
        byUid.set(subscription.uid, entries);
      }
      purchases = purchases.map((purchase) => ({
        ...purchase,
        purchaseData: byUid.get(purchase.purchase_uid) || [],
      }));
    }

    return purchases;
  }

  async makePurchase(purchase_data: PurchaseDto, user: any = {}) {
    if (!user?.uid) {
      throw new BadRequestException({
        message: `user id required for transaction`,
      });
    }

    const uid = nanoid();
    const now = new Date();
    const payload = {
      ...purchase_data,
      uid,
      user_uid: user.uid,
      purchased_date: purchase_data.purchased_date || now,
      active: true,
      createdAt: now,
      updatedAt: now,
    };
    const purchaseRef = this.purchaseCollection.doc(uid);

    await this.firebaseService
      .getFirestore()
      .runTransaction(async (transaction) => {
        const snapshot = await transaction.get(purchaseRef);
        if (snapshot.exists) {
          throw new BadRequestException('purchase already exists');
        }
        transaction.create(purchaseRef, payload);
      });

    return payload;
  }

  async updatePurchase(data: UpdatePurchaseDto, uid: string) {
    if (!uid || uid.includes('/')) return null;
    const update = Object.fromEntries(
      Object.entries(data as Record<string, unknown>).filter(
        ([key, value]) => UPDATE_FIELDS.has(key) && value !== undefined,
      ),
    );
    const purchaseRef = this.purchaseCollection.doc(uid);

    return this.firebaseService
      .getFirestore()
      .runTransaction(async (transaction) => {
        const snapshot = await transaction.get(purchaseRef);
        if (!snapshot.exists) return null;

        const updatedAt = new Date();
        const updated = { ...snapshot.data(), ...update, updatedAt };
        transaction.update(purchaseRef, { ...update, updatedAt });
        return updated;
      });
  }

  getParsedQuery(query: IQuery = {}) {
    let {
      uid,
      purchase_uid,
      active = true,
      populate_purchase_data = false,
      purchase_type,
      user_uid,
      count,
    } = query;

    active = [true, 'true'].includes(active as any);
    purchase_uid = purchase_uid?.toString() || null;
    uid = uid ? (Array.isArray(uid) ? uid : [uid]) : null;
    populate_purchase_data = [true, 'true'].includes(
      populate_purchase_data as any,
    );
    purchase_type = PURCHASE_ENUM.includes(purchase_type?.toString())
      ? purchase_type?.toString()
      : null;
    user_uid = user_uid?.toString() || null;
    count = [true, 'true'].includes(count as any) ? count : null;

    return {
      uid,
      active,
      purchase_uid,
      populate_purchase_data,
      purchase_type,
      user_uid,
      count,
    };
  }
}
