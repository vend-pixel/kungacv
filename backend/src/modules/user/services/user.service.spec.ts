import { BadRequestException } from '@nestjs/common';
import { FirebaseService } from '../../firebase/firebase.service';
import { UserService } from './user.service';

type StoredValue = Record<string, any>;
type Filter = { field: string; operator: '==' | 'in'; value: any };

class MemorySnapshot {
  constructor(
    readonly id: string,
    private readonly value?: StoredValue,
  ) {}

  get exists() {
    return this.value !== undefined;
  }

  data() {
    return this.value ? { ...this.value } : undefined;
  }
}

class MemoryDocumentReference {
  readonly id: string;
  readonly path: string;

  constructor(
    private readonly firestore: MemoryFirestore,
    private readonly collectionName: string,
    id: string,
  ) {
    this.id = id;
    this.path = `${collectionName}/${id}`;
  }

  async get() {
    return new MemorySnapshot(this.id, this.firestore.records.get(this.path));
  }
}

class MemoryQuery {
  private readonly filters: Filter[];
  private readonly maxResults?: number;

  constructor(
    private readonly firestore: MemoryFirestore,
    private readonly collectionName: string,
    filters: Filter[] = [],
    maxResults?: number,
  ) {
    this.filters = filters;
    this.maxResults = maxResults;
  }

  where(field: string, operator: '==' | 'in', value: any) {
    return new MemoryQuery(this.firestore, this.collectionName, [
      ...this.filters,
      { field, operator, value },
    ]);
  }

  limit(maxResults: number) {
    return new MemoryQuery(
      this.firestore,
      this.collectionName,
      this.filters,
      maxResults,
    );
  }

  async get() {
    const prefix = `${this.collectionName}/`;
    let docs = [...this.firestore.records.entries()]
      .filter(([path]) => path.startsWith(prefix))
      .filter(([, value]) =>
        this.filters.every(({ field, operator, value: expected }) =>
          operator === 'in'
            ? expected.includes(value[field])
            : value[field] === expected,
        ),
      )
      .map(
        ([path, value]) => new MemorySnapshot(path.slice(prefix.length), value),
      );
    if (this.maxResults !== undefined) docs = docs.slice(0, this.maxResults);
    return { docs };
  }
}

class MemoryCollection extends MemoryQuery {
  constructor(
    firestore: MemoryFirestore,
    private readonly collectionPath: string,
  ) {
    super(firestore, collectionPath);
  }

  doc(id: string) {
    return new MemoryDocumentReference(
      (this as any).firestore,
      this.collectionPath,
      id,
    );
  }
}

class MemoryFirestore {
  readonly records = new Map<string, StoredValue>();

  collection(name: string) {
    return new MemoryCollection(this, name);
  }

  async runTransaction<T>(callback: (transaction: any) => Promise<T>) {
    const writes: Array<() => void> = [];
    const transaction = {
      get: async (target: any) => {
        if (target instanceof MemoryDocumentReference) {
          return target.get();
        }
        return target.get();
      },
      create: (reference: MemoryDocumentReference, value: StoredValue) => {
        writes.push(() => {
          if (this.records.has(reference.path)) {
            throw new Error(`Document already exists: ${reference.path}`);
          }
          this.records.set(reference.path, { ...value });
        });
      },
      set: (reference: MemoryDocumentReference, value: StoredValue) => {
        writes.push(() => this.records.set(reference.path, { ...value }));
      },
      update: (reference: MemoryDocumentReference, value: StoredValue) => {
        writes.push(() => {
          const current = this.records.get(reference.path);
          if (!current)
            throw new Error(`Document does not exist: ${reference.path}`);
          this.records.set(reference.path, { ...current, ...value });
        });
      },
      delete: (reference: MemoryDocumentReference) => {
        writes.push(() => this.records.delete(reference.path));
      },
    };

    const result = await callback(transaction);
    writes.forEach((write) => write());
    return result;
  }
}

const setup = () => {
  const firestore = new MemoryFirestore();
  const firebaseService = {
    getFirestore: jest.fn(() => firestore),
  } as unknown as FirebaseService;
  return { firestore, service: new UserService(firebaseService) };
};

describe('UserService Firestore persistence', () => {
  it('reserves normalized emails transactionally and rejects duplicate accounts', async () => {
    const { firestore, service } = setup();

    const created = await service.createUser({
      name: 'Ada',
      email: '  ADA@Example.com ',
      password: 'argon2-hash',
      role: 'user',
    });

    expect(created.email).toBe('ada@example.com');
    expect(firestore.records.get('webUserEmails/ada@example.com')).toEqual({
      uid: created.uid,
    });
    expect(firestore.records.get(`webUsers/${created.uid}`)).toMatchObject({
      email: 'ada@example.com',
      password: 'argon2-hash',
    });

    await expect(
      service.createUser({
        name: 'Another Ada',
        email: 'Ada@Example.com',
        password: 'other-hash',
        role: 'user',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(
      [...firestore.records.keys()].filter((path) =>
        path.startsWith('webUsers/'),
      ),
    ).toHaveLength(1);
  });

  it('changes email and reservation together, rejecting an email owned by another user', async () => {
    const { firestore, service } = setup();
    const first = await service.createUser({
      name: 'First',
      email: 'first@example.com',
      password: 'first-hash',
      role: 'user',
    });
    const second = await service.createUser({
      name: 'Second',
      email: 'second@example.com',
      password: 'second-hash',
      role: 'user',
    });

    await expect(
      service.updateUser({ email: '  NEW@Example.com ' }, { uid: first.uid }),
    ).resolves.toMatchObject({ email: 'new@example.com' });
    expect(firestore.records.has('webUserEmails/first@example.com')).toBe(
      false,
    );
    expect(firestore.records.get('webUserEmails/new@example.com')).toEqual({
      uid: first.uid,
    });

    await expect(
      service.updateUser({ email: 'second@example.com' }, { uid: first.uid }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(firestore.records.get(`webUsers/${first.uid}`)?.email).toBe(
      'new@example.com',
    );
    expect(firestore.records.get('webUserEmails/second@example.com')).toEqual({
      uid: second.uid,
    });
  });

  it('preserves uid, email, name, and active filters and redacts secrets from public outputs', async () => {
    const { service } = setup();
    const activeUser = await service.createUser({
      name: 'Ada',
      email: 'ada@example.com',
      password: 'argon2-hash',
      role: 'user',
    });
    await service.createUser({
      name: 'Grace',
      email: 'grace@example.com',
      password: 'another-hash',
      role: 'user',
      active: false,
    });

    await expect(
      service.getAllUsers({
        uid: [activeUser.uid],
        email: [' ADA@example.com '],
        name: ['Ada'],
        active: true,
      }),
    ).resolves.toEqual([
      expect.objectContaining({
        uid: activeUser.uid,
        email: 'ada@example.com',
      }),
    ]);

    const [publicUser] = await service.getAllUsers({
      email: 'ADA@example.com',
    });
    expect(publicUser).not.toHaveProperty('password');
    expect(publicUser).not.toHaveProperty('deleted_at');
    expect(publicUser).not.toHaveProperty('deleted_by');
    await expect(
      service.findOne({ email: 'ADA@example.com' }),
    ).resolves.toMatchObject({
      password: 'argon2-hash',
    });
  });
});
