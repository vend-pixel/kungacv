import { NotFoundException } from '@nestjs/common';
import { Timestamp } from 'firebase-admin/firestore';
import { FirebaseService } from '../../firebase/firebase.service';
import { ResumeService } from './resume.service';

const makeResume = (overrides: Record<string, any> = {}) => ({
  resume_uid: 'resume-1',
  user_uid: 'user-1',
  title: 'Resume',
  template: 'standard',
  content: { personalInfo: { fullName: 'Test User' } },
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  ...overrides,
});

const makeService = () => {
  const documents = new Map<string, Record<string, any>>();
  const references = new Map<string, any>();
  let listOwner: string | undefined;

  const doc = jest.fn((id: string) => {
    if (!references.has(id)) {
      references.set(id, {
        get: jest.fn(async () => {
          const data = documents.get(id);
          return {
            exists: Boolean(data),
            data: () => (data ? { ...data } : undefined),
          };
        }),
        set: jest.fn(async (data: Record<string, any>) => {
          documents.set(id, { ...data });
        }),
        update: jest.fn(async (updates: Record<string, any>) => {
          const data = documents.get(id);
          if (!data) throw new Error('document does not exist');
          documents.set(id, { ...data, ...updates });
        }),
        delete: jest.fn(async () => {
          documents.delete(id);
        }),
      });
    }
    return references.get(id);
  });

  const query: any = {
    where: jest.fn((_field: string, _operator: string, owner: string) => {
      listOwner = owner;
      return query;
    }),
    orderBy: jest.fn(() => query),
    get: jest.fn(async () => {
      const docs = [...documents.entries()]
        .filter(([, resume]) => resume.user_uid === listOwner)
        .sort(
          ([, left], [, right]) =>
            right.updatedAt.getTime() - left.updatedAt.getTime(),
        )
        .map(([id, resume]) => ({ id, data: () => ({ ...resume }) }));
      return { docs };
    }),
  };
  const collection = {
    doc,
    where: query.where,
    orderBy: query.orderBy,
    get: query.get,
  };
  const firestore = { collection: jest.fn(() => collection) };
  const firebaseService = {
    getFirestore: jest.fn(() => firestore),
  } as unknown as FirebaseService;

  return {
    service: new ResumeService(firebaseService),
    documents,
    firestore,
    collection,
    doc,
    query,
  };
};

describe('ResumeService Firestore persistence', () => {
  it('creates, reads, updates, and removes an owner-scoped resume', async () => {
    const { service, documents } = makeService();
    const created = await service.create(
      { uid: 'user-1' },
      { title: '  My resume  ', template: 'modern', content: { name: 'A' } },
    );

    expect(created).toMatchObject({
      user_uid: 'user-1',
      title: 'My resume',
      template: 'modern',
      content: { name: 'A' },
    });
    expect(created.createdAt).toBeInstanceOf(Date);
    expect(created.updatedAt).toBeInstanceOf(Date);
    expect(documents.get(created.resume_uid)).toEqual(created);
    documents.set(created.resume_uid, {
      ...created,
      createdAt: Timestamp.fromDate(created.createdAt),
      updatedAt: Timestamp.fromDate(created.updatedAt),
    });
    const fetched = await service.getOne({ uid: 'user-1' }, created.resume_uid);
    expect(fetched).toEqual(created);
    expect(fetched.createdAt).toBeInstanceOf(Date);
    expect(fetched.updatedAt).toBeInstanceOf(Date);

    const updated = await service.update(
      { uid: 'user-1' },
      created.resume_uid,
      { title: '  Updated  ', template: 'classic', content: { name: 'B' } },
    );
    expect(updated).toMatchObject({
      resume_uid: created.resume_uid,
      title: 'Updated',
      template: 'classic',
      content: { name: 'B' },
    });
    expect(updated.updatedAt.getTime()).toBeGreaterThanOrEqual(
      created.updatedAt.getTime(),
    );

    expect(await service.remove({ uid: 'user-1' }, created.resume_uid)).toEqual(
      {
        resume_uid: created.resume_uid,
        deleted: true,
      },
    );
    expect(documents.has(created.resume_uid)).toBe(false);
    await expect(
      service.getOne({ uid: 'user-1' }, created.resume_uid),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('does not expose or mutate another user’s resume', async () => {
    const { service, documents } = makeService();
    const resume = await service.create(
      { uid: 'owner' },
      { title: 'Private', content: { secret: true } },
    );

    await expect(
      service.getOne({ uid: 'other-user' }, resume.resume_uid),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      service.update({ uid: 'other-user' }, resume.resume_uid, {
        content: { secret: false },
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      service.remove({ uid: 'other-user' }, resume.resume_uid),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(documents.get(resume.resume_uid)).toEqual(resume);
  });

  it('filters by owner, sorts newest first, and omits content from list results', async () => {
    const { service, collection, query, doc } = makeService();
    const older = makeResume({ resume_uid: 'older' });
    const newer = makeResume({
      resume_uid: 'newer',
      updatedAt: new Date('2026-02-01T00:00:00.000Z'),
    });
    const otherOwner = makeResume({
      resume_uid: 'other',
      user_uid: 'user-2',
      updatedAt: new Date('2026-03-01T00:00:00.000Z'),
    });
    await doc(older.resume_uid).set(older);
    await doc(newer.resume_uid).set(newer);
    await doc(otherOwner.resume_uid).set(otherOwner);

    const results = await service.list({ uid: 'user-1' });

    expect(collection.doc).toHaveBeenCalledTimes(3);
    expect(query.where).toHaveBeenCalledWith('user_uid', '==', 'user-1');
    expect(query.orderBy).toHaveBeenCalledWith('updatedAt', 'desc');
    expect(results.map((resume) => resume.resume_uid)).toEqual([
      'newer',
      'older',
    ]);
    expect(results.every((resume) => !('content' in resume))).toBe(true);
    expect(results[0]).toMatchObject({
      title: 'Resume',
      template: 'standard',
      createdAt: expect.any(Date),
      updatedAt: expect.any(Date),
    });
  });

  it('duplicates a resume with the same content and template under a new UID', async () => {
    const { service } = makeService();
    const source = await service.create(
      { uid: 'user-1' },
      {
        title: 'Original',
        template: 'modern',
        content: { experience: ['Role'] },
      },
    );

    const duplicate = await service.duplicate(
      { uid: 'user-1' },
      source.resume_uid,
    );

    expect(duplicate).toMatchObject({
      user_uid: 'user-1',
      title: 'Copy of Original',
      template: 'modern',
      content: { experience: ['Role'] },
    });
    expect(duplicate.resume_uid).not.toBe(source.resume_uid);
    expect(duplicate.createdAt).toBeInstanceOf(Date);
  });
});
