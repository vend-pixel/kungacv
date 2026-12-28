import { BadRequestException } from '@nestjs/common';
import { PurchaseService } from './purchase.service';

type StoredDoc = Record<string, any>;

const createFirestoreMock = () => {
  const records = new Map<string, StoredDoc>();
  const collectionNames: string[] = [];
  const collection = {
    doc: jest.fn((id: string) => ({
      id,
      get: async () => {
        const data = records.get(id);
        return { id, exists: Boolean(data), data: () => data && { ...data } };
      },
    })),
    where: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    get: async () => ({
      docs: [...records.entries()].map(([id, data]) => ({
        id,
        data: () => ({ ...data }),
      })),
    }),
  };
  const firestore: any = {
    collection: jest.fn((name: string) => {
      collectionNames.push(name);
      return collection;
    }),
    runTransaction: async (callback: (transaction: any) => Promise<any>) =>
      callback({
        get: async (ref: any) => ref.get(),
        create: (ref: any, data: StoredDoc) => {
          if (records.has(ref.id)) throw new Error('already exists');
          records.set(ref.id, { ...data });
        },
        update: (ref: any, data: StoredDoc) => {
          const current = records.get(ref.id);
          if (!current) throw new Error('missing document');
          records.set(ref.id, { ...current, ...data });
        },
      }),
  };
  return { firestore, records, collection, collectionNames };
};

describe('PurchaseService', () => {
  let service: PurchaseService;
  let records: Map<string, StoredDoc>;
  let collection: any;
  let collectionNames: string[];

  beforeEach(() => {
    jest.clearAllMocks();
    const mock = createFirestoreMock();
    records = mock.records;
    collection = mock.collection;
    collectionNames = mock.collectionNames;
    service = new PurchaseService({
      getFirestore: jest.fn(() => mock.firestore),
    } as any);
  });

  it('creates purchase records in webPurchases under their uid', async () => {
    const purchase = await service.makePurchase(
      {
        purchase_type: 'subscription',
        purchase_uid: 'sub_1',
        price: 4000,
      } as any,
      { uid: 'user_1' },
    );

    expect(records.get(purchase.uid)).toMatchObject({
      uid: purchase.uid,
      user_uid: 'user_1',
      purchase_uid: 'sub_1',
      active: true,
    });
    expect(collection.doc).toHaveBeenCalledWith(purchase.uid);
  });

  it('requires an authenticated user to create a purchase', async () => {
    await expect(service.makePurchase({} as any, {})).rejects.toThrow(
      BadRequestException,
    );
    expect(records.size).toBe(0);
  });

  it('filters Firestore purchases to the requesting user and active state', async () => {
    records.set('p1', {
      uid: 'p1',
      user_uid: 'user_1',
      active: true,
      purchase_uid: 'sub_1',
    });
    records.set('p2', {
      uid: 'p2',
      user_uid: 'user_2',
      active: true,
      purchase_uid: 'sub_2',
    });

    const result = await service.getPurchases(
      { active: true },
      { uid: 'user_1', role: 'user' },
    );

    expect(collection.where).toHaveBeenCalledWith('active', '==', true);
    expect(collection.where).toHaveBeenCalledWith('user_uid', '==', 'user_1');
    expect(result).toHaveLength(1);
    expect(result[0].uid).toBe('p1');
  });

  it('enriches subscription purchase data from Firestore', async () => {
    records.set('p1', {
      uid: 'p1',
      user_uid: 'user_1',
      active: true,
      purchase_type: 'subscription',
      purchase_uid: 'sub_1',
    });
    const subscription = { uid: 'sub_1', name: 'Pro Plan' };
    records.set('sub_1', { name: subscription.name });

    const result = await service.getPurchases(
      {
        active: true,
        populate_purchase_data: true,
        purchase_type: 'subscription',
      },
      { uid: 'user_1', role: 'user' },
    );

    expect(result[0].purchaseData).toEqual([subscription]);
    expect(collectionNames).toContain('webSubscriptions');
  });

  it('updates records transactionally without allowing purchase identity changes', async () => {
    records.set('p1', {
      uid: 'p1',
      user_uid: 'user_1',
      purchase_type: 'subscription',
      purchase_uid: 'sub_1',
      active: true,
      price: 10,
    });

    const updated = await service.updatePurchase(
      { price: 20, purchase_uid: 'changed', purchase_type: 'other' } as any,
      'p1',
    );

    expect(updated).toMatchObject({
      uid: 'p1',
      purchase_uid: 'sub_1',
      purchase_type: 'subscription',
      price: 20,
    });
    expect(records.get('p1')?.purchase_uid).toBe('sub_1');
  });

  it('rejects list scans beyond the safe bound rather than silently omitting results', async () => {
    for (let index = 0; index < 5001; index += 1) {
      records.set(`p${index}`, {
        uid: `p${index}`,
        user_uid: 'admin_1',
        active: true,
      });
    }

    await expect(
      service.getPurchases({ active: true }, { role: 'admin' }),
    ).rejects.toThrow('5000 record scan limit');
  });
});
