import { ConflictException } from '@nestjs/common';
import { SubscriptionService } from './subscriptions.service';

const memoryFirestore = () => {
  const stores = new Map<string, Map<string, any>>();
  const collection = (name: string) => {
    const store = stores.get(name) || new Map<string, any>();
    stores.set(name, store);
    const doc = (id: string) => ({
      id,
      get: jest.fn(async () => ({
        exists: store.has(id),
        data: () => store.get(id),
      })),
      set: jest.fn(async (value: any) => {
        store.set(id, value);
      }),
      create: jest.fn(async (value: any) => {
        if (store.has(id)) throw new Error('already exists');
        store.set(id, value);
      }),
      delete: jest.fn(async () => {
        store.delete(id);
      }),
    });
    return {
      doc,
      limit: jest.fn(() => ({
        get: jest.fn(async () => {
          const docs = [...store.entries()].map(([id, value]) => ({
            id,
            data: () => value,
          }));
          return { docs, size: docs.length };
        }),
      })),
    };
  };
  const firestore = {
    collection,
    runTransaction: jest.fn(async (callback: (tx: any) => Promise<any>) =>
      callback({
        get: (ref: any) => ref.get(),
        create: (ref: any, value: any) => ref.create(value),
        set: (ref: any, value: any) => ref.set(value),
        delete: (ref: any) => ref.delete(),
      }),
    ),
  };
  return { firestore, stores };
};

const query = (values: any = {}) => ({
  page: 1,
  perPage: 25,
  sort: 'sortOrder',
  order: 'asc',
  includeDeleted: false,
  ...values,
});

describe('SubscriptionService Firestore persistence', () => {
  let service: SubscriptionService;
  let firestore: ReturnType<typeof memoryFirestore>['firestore'];

  beforeEach(() => {
    const memory = memoryFirestore();
    firestore = memory.firestore;
    service = new SubscriptionService({
      getFirestore: () => firestore,
      serializeFirestoreData: (value: any) => value,
    } as any);
  });

  it('creates admin pricing in webSubscriptions and reserves its slug transactionally', async () => {
    const created = await service.createAdmin(
      { name: 'Pro Monthly', slug: 'Pro Monthly', duration: 30 },
      'admin_1',
    );
    expect(created).toEqual(
      expect.objectContaining({ slug: 'pro-monthly', created_by: 'admin_1' }),
    );
    expect(
      (
        await firestore.collection('webSubscriptions').doc(created.uid).get()
      ).data(),
    ).toEqual(created);
    expect(
      (
        await firestore
          .collection('webSubscriptionSlugIndex')
          .doc(`slug_${Buffer.from('pro-monthly').toString('base64url')}`)
          .get()
      ).data(),
    ).toEqual({ uid: created.uid });
    expect(firestore.runTransaction).toHaveBeenCalledTimes(1);
  });

  it('rejects duplicate package slugs using the Firestore index', async () => {
    await service.createAdmin(
      { name: 'Pro', slug: 'pro', duration: 30 },
      'admin_1',
    );
    await expect(
      service.createAdmin(
        { name: 'Pro duplicate', slug: 'pro', duration: 30 },
        'admin_2',
      ),
    ).rejects.toThrow(ConflictException);
  });

  it('preserves list filtering, ordering, pagination, and search', async () => {
    await service.createAdmin(
      { name: 'Basic', slug: 'basic', duration: 30, sortOrder: 2 },
      'admin',
    );
    await service.createAdmin(
      { name: 'Pro monthly', slug: 'pro-monthly', duration: 30, sortOrder: 1 },
      'admin',
    );
    await service.createAdmin(
      { name: 'Removed', slug: 'removed', duration: 30, active: false },
      'admin',
    );

    const result = await service.listAdmin(
      query({ search: 'PRO', perPage: 1 } as any) as any,
    );
    expect(result.subscriptions).toHaveLength(1);
    expect(result.subscriptions[0].slug).toBe('pro-monthly');
    expect(result).toEqual(
      expect.objectContaining({ count: 1, page: 1, perPage: 1 }),
    );
  });

  it('enforces slug uniqueness for the legacy subscription create path too', async () => {
    await service.createSubscription({
      name: 'Legacy package',
      duration: 30,
      slug: 'LEGACY-SLUG',
    } as any);
    await expect(
      service.createSubscription({
        name: 'Duplicate',
        duration: 30,
        slug: ' legacy-slug ',
      } as any),
    ).rejects.toThrow(ConflictException);
  });

  it('keeps public list filters and legacy update behavior', async () => {
    const created = await service.createSubscription({
      name: 'Zero price',
      duration: 7,
      price: 0,
    } as any);
    const all = await service.getAllSubscriptions(
      service.getParsedQuery({ active: true, minPrice: 0 } as any),
    );
    expect(all).toEqual([
      expect.objectContaining({ uid: created.uid, name: 'Zero price' }),
    ]);
    const updated = await service.editSubscriptions({ uid: created.uid }, {
      name: 'Updated',
    } as any);
    expect(updated).toEqual(
      expect.objectContaining({ name: 'Updated', uid: created.uid }),
    );
  });

  it('surfaces bounded-scan truncation for admin list results', async () => {
    const originalCollection = firestore.collection;
    jest.spyOn(firestore, 'collection').mockImplementation(((name: string) => {
      const base = originalCollection(name);
      if (name !== 'webSubscriptions') return base;
      return {
        ...base,
        limit: jest.fn(() => ({
          get: jest.fn(async () => ({
            size: 5001,
            docs: Array.from({ length: 5001 }, (_, index) => ({
              id: String(index),
              data: () => ({
                uid: String(index),
                name: `pkg ${index}`,
                active: true,
                deleted_at: null,
              }),
            })),
          })),
        })),
      } as any;
    }) as any);
    const result = await service.listAdmin(query() as any);
    expect(result.truncated).toBe(true);
    expect(result.count).toBe(5000);
  });
});
