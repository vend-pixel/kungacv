import { BadRequestException, ConflictException } from '@nestjs/common';
import { TemplateService } from './template.service';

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
  return { firestore };
};

const listQuery = (values: any = {}) => ({
  page: 1,
  perPage: 25,
  sort: 'sortOrder',
  order: 'asc',
  includeDeleted: false,
  ...values,
});

describe('TemplateService Firestore persistence', () => {
  let service: TemplateService;
  let firestore: ReturnType<typeof memoryFirestore>['firestore'];
  const cloudinaryService = {
    uploadPreview: jest.fn(),
    deletePreview: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    const memory = memoryFirestore();
    firestore = memory.firestore;
    service = new TemplateService(
      {
        getFirestore: () => firestore,
        serializeFirestoreData: (value: any) => value,
      } as any,
      cloudinaryService as any,
    );
  });

  it('creates an unpublished draft in webTemplates and reserves its slug transactionally', async () => {
    const result = await service.create(
      { name: 'Classic Blue', slug: 'Classic Blue', config: {} },
      'admin_1',
    );
    expect(result).toEqual(
      expect.objectContaining({
        slug: 'classic-blue',
        published: false,
        createdBy: 'admin_1',
      }),
    );
    expect(
      (await firestore.collection('webTemplates').doc(result.uid).get()).data(),
    ).toEqual(result);
    expect(
      (
        await firestore
          .collection('webTemplateSlugIndex')
          .doc('classic-blue')
          .get()
      ).data(),
    ).toEqual({ uid: result.uid });
    expect(firestore.runTransaction).toHaveBeenCalledTimes(1);
  });

  it('rejects duplicate slugs', async () => {
    await service.create(
      { name: 'Classic', slug: 'classic', config: {} },
      'admin_1',
    );
    await expect(
      service.create(
        { name: 'Classic duplicate', slug: 'classic', config: {} },
        'admin_2',
      ),
    ).rejects.toThrow(ConflictException);
  });

  it('checks package documents and requires active packages to publish paid templates', async () => {
    const pkgRef = firestore.collection('webSubscriptions').doc('pkg_1');
    await pkgRef.set({ uid: 'pkg_1', active: false, deleted_at: null });
    const template = await service.create(
      {
        name: 'Paid design',
        slug: 'paid-design',
        config: {},
        access: 'paid' as any,
        packageUids: ['pkg_1'],
      },
      'admin_1',
    );
    const templateRef = firestore.collection('webTemplates').doc(template.uid);
    const draft = (await templateRef.get()).data();
    await templateRef.set({
      ...draft,
      previewUrl: 'https://cloudinary.example/preview.webp',
    });
    await expect(service.publish(template.uid, 'admin_1')).rejects.toThrow(
      BadRequestException,
    );
  });

  it('filters template lists, keeps pagination envelopes, and returns a truncation flag', async () => {
    const one = await service.create(
      { name: 'Modern', slug: 'modern', config: {}, sortOrder: 2 },
      'admin',
    );
    const two = await service.create(
      { name: 'Classic', slug: 'classic', config: {}, sortOrder: 1 },
      'admin',
    );
    const oneRef = firestore.collection('webTemplates').doc(one.uid);
    const oneData = (await oneRef.get()).data();
    await oneRef.set({ ...oneData, published: true });
    const twoRef = firestore.collection('webTemplates').doc(two.uid);
    const twoData = (await twoRef.get()).data();
    await twoRef.set({ ...twoData, published: true });

    const result = await service.listPublic(
      listQuery({ search: 'CLASSIC', perPage: 1 }) as any,
    );
    expect(result.data).toEqual([expect.objectContaining({ slug: 'classic' })]);
    expect(result).toEqual(
      expect.objectContaining({ total: 1, page: 1, perPage: 1 }),
    );
  });

  it('marks template list results when the bounded scan is truncated', async () => {
    const originalCollection = firestore.collection;
    jest.spyOn(firestore, 'collection').mockImplementation(((name: string) => {
      const base = originalCollection(name);
      if (name !== 'webTemplates') return base;
      return {
        ...base,
        limit: jest.fn(() => ({
          get: jest.fn(async () => ({
            size: 5001,
            docs: Array.from({ length: 5001 }, (_, index) => ({
              id: String(index),
              data: () => ({
                uid: String(index),
                name: `template ${index}`,
                slug: `template-${index}`,
                active: true,
                published: true,
                deletedAt: null,
              }),
            })),
          })),
        })),
      } as any;
    }) as any);

    const result = await service.listPublic(listQuery() as any);
    expect(result.truncated).toBe(true);
    expect(result.total).toBe(5000);
  });

  it('maintains slug index on updates and prevents changing a published template slug', async () => {
    const created = await service.create(
      { name: 'A template', slug: 'a-template', config: {} },
      'admin',
    );
    await service.update(
      created.uid,
      { slug: 'renamed-template' } as any,
      'admin',
    );
    expect(
      (
        await firestore
          .collection('webTemplateSlugIndex')
          .doc('a-template')
          .get()
      ).exists,
    ).toBe(false);
    expect(
      (
        await firestore
          .collection('webTemplateSlugIndex')
          .doc('renamed-template')
          .get()
      ).data(),
    ).toEqual({ uid: created.uid });
    const ref = firestore.collection('webTemplates').doc(created.uid);
    const data = (await ref.get()).data();
    await ref.set({ ...data, published: true });
    await expect(
      service.update(created.uid, { slug: 'cannot-change' } as any, 'admin'),
    ).rejects.toThrow(BadRequestException);
  });

  it('persists preview replacement before deleting the old Cloudinary asset', async () => {
    const created = await service.create(
      { name: 'Preview template', slug: 'preview-template', config: {} },
      'admin',
    );
    const ref = firestore.collection('webTemplates').doc(created.uid);
    const data = (await ref.get()).data();
    await ref.set({ ...data, previewPublicId: 'old_public_id', version: 2 });
    cloudinaryService.uploadPreview.mockResolvedValue({
      secureUrl: 'https://cloudinary.example/new.webp',
      publicId: 'new_public_id',
    });
    cloudinaryService.deletePreview.mockResolvedValue(undefined);

    const saved = await service.uploadPreview(created.uid, {
      buffer: Buffer.from('image'),
      mimetype: 'image/webp',
      size: 5,
    });
    expect(saved).toEqual(
      expect.objectContaining({ previewPublicId: 'new_public_id' }),
    );
    expect(cloudinaryService.deletePreview).toHaveBeenCalledWith(
      'old_public_id',
    );
  });
});
