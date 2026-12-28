import { ConfigService } from '@nestjs/config';
import { ServiceUnavailableException } from '@nestjs/common';
import {
  applicationDefault,
  cert,
  getApps,
  initializeApp,
} from 'firebase-admin/app';
import {
  DocumentReference,
  GeoPoint,
  getFirestore,
  Timestamp,
} from 'firebase-admin/firestore';
import {
  isFirebaseConfigured,
  normalizeFirebasePrivateKey,
  parseFirebaseServiceAccountJson,
} from '../../../config/app.config';
import { FirebaseService } from './firebase.service';

jest.mock('firebase-admin/app', () => ({
  applicationDefault: jest.fn(() => ({ applicationDefault: true })),
  cert: jest.fn((credentials) => ({ credentials })),
  getApps: jest.fn(() => []),
  initializeApp: jest.fn(() => ({ name: 'kungacv-admin-firestore' })),
}));

jest.mock('firebase-admin/firestore', () => ({
  DocumentReference: class MockDocumentReference {
    constructor(public readonly path: string) {}
  },
  GeoPoint: class MockGeoPoint {
    constructor(
      public readonly latitude: number,
      public readonly longitude: number,
    ) {}
  },
  Timestamp: class MockTimestamp {
    constructor(private readonly date: Date) {}

    toDate() {
      return this.date;
    }
  },
  getFirestore: jest.fn(() => ({
    database: 'mock-firestore',
    settings: jest.fn(),
  })),
}));

const makeService = (firebaseConfig: Record<string, unknown> = {}) => {
  const configService = {
    get: jest.fn(() => firebaseConfig),
  } as unknown as ConfigService;

  return new FirebaseService(configService);
};

describe('FirebaseService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getApps as jest.Mock).mockReturnValue([]);
    (initializeApp as jest.Mock).mockReturnValue({
      name: 'kungacv-admin-firestore',
    });
    (getFirestore as jest.Mock).mockReturnValue({
      database: 'mock-firestore',
      settings: jest.fn(),
    });
  });

  it('reports unconfigured status and refuses Firestore access without credentials', () => {
    const service = makeService({ projectId: 'project-only' });

    expect(service.isConfigured()).toBe(false);
    expect(service.getStatus()).toEqual({
      configured: false,
      projectId: 'project-only',
    });
    let thrown: ServiceUnavailableException;
    try {
      service.getFirestore();
    } catch (error) {
      thrown = error as ServiceUnavailableException;
    }
    expect(thrown).toBeInstanceOf(ServiceUnavailableException);
    expect(thrown.getResponse()).toEqual({
      message: 'Firebase is not configured',
      configured: false,
    });
    expect(initializeApp).not.toHaveBeenCalled();
  });

  it('normalizes escaped newlines in private keys', () => {
    const privateKey = 'line one\\nline two';
    expect(normalizeFirebasePrivateKey(privateKey)).toBe('line one\nline two');
    expect(
      parseFirebaseServiceAccountJson(
        JSON.stringify({
          project_id: 'firebase-project',
          client_email: 'service@example.test',
          private_key: privateKey,
        }),
      )?.private_key,
    ).toBe('line one\nline two');
  });

  it('accepts raw and base64 service-account JSON as configured credentials', () => {
    const account = {
      project_id: 'firebase-project',
      client_email: 'service@example.test',
      private_key: 'key',
    };
    const raw = JSON.stringify(account);

    expect(parseFirebaseServiceAccountJson(raw)).toMatchObject(account);
    expect(
      parseFirebaseServiceAccountJson(Buffer.from(raw).toString('base64')),
    ).toMatchObject(account);
    expect(isFirebaseConfigured({ serviceAccountJson: raw })).toBe(true);
    expect(
      isFirebaseConfigured({ credentialsPath: '/secrets/service.json' }),
    ).toBe(true);
    expect(
      isFirebaseConfigured({
        projectId: 'id',
        clientEmail: 'email',
        privateKey: 'key',
      }),
    ).toBe(true);
    expect(
      isFirebaseConfigured({ useApplicationDefaultCredentials: true }),
    ).toBe(true);
    expect(isFirebaseConfigured({ serviceAccountJson: 'not-json' })).toBe(
      false,
    );
  });

  it('selects a named database while preserving lazy initialization', () => {
    const firestore = {
      database: 'mock-firestore',
      settings: jest.fn(),
    };
    (getFirestore as jest.Mock).mockReturnValue(firestore);
    const service = makeService({
      projectId: 'firebase-project',
      clientEmail: 'service@example.test',
      privateKey: 'key',
      databaseId: 'mobile-db',
    });

    expect(service.getStatus()).toEqual({
      configured: true,
      projectId: 'firebase-project',
      databaseId: 'mobile-db',
    });
    expect(service.getFirestore()).toBe(firestore);
    expect(firestore.settings).toHaveBeenCalledWith({
      databaseId: 'mobile-db',
    });
    expect(service.getFirestore()).toBe(firestore);
    expect(firestore.settings).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      'inline credentials',
      {
        projectId: 'firebase-project',
        clientEmail: 'service@example.test',
        privateKey: 'key',
      },
    ],
    [
      'service-account JSON',
      {
        serviceAccountJson: JSON.stringify({
          project_id: 'firebase-project',
          client_email: 'service@example.test',
          private_key: 'key',
        }),
      },
    ],
    ['mounted credentials file', { credentialsPath: '/secrets/firebase.json' }],
  ])(
    'keeps named database selection with %s credentials',
    (_source, credentials) => {
      const settings = jest.fn();
      (getFirestore as jest.Mock).mockReturnValue({ settings });
      const service = makeService({ ...credentials, databaseId: 'mobile-db' });

      service.getFirestore();

      expect(settings).toHaveBeenCalledWith({ databaseId: 'mobile-db' });
    },
  );

  it('uses Application Default Credentials for Render OIDC credential files', () => {
    const service = makeService({
      projectId: 'firebase-project',
      databaseId: 'mobile-db',
      useApplicationDefaultCredentials: true,
    });

    service.getFirestore();

    expect(applicationDefault).toHaveBeenCalledTimes(1);
    expect(initializeApp).toHaveBeenCalledWith(
      {
        credential: { applicationDefault: true },
        projectId: 'firebase-project',
      },
      'kungacv-admin-firestore',
    );
  });

  it('leaves the Admin SDK default database unchanged when no database ID is set', () => {
    const settings = jest.fn();
    (getFirestore as jest.Mock).mockReturnValue({ settings });
    const service = makeService({
      projectId: 'firebase-project',
      clientEmail: 'service@example.test',
      privateKey: 'key',
    });

    service.getFirestore();

    expect(settings).not.toHaveBeenCalled();
  });

  it('initializes lazily once and reuses the Firestore client', () => {
    const service = makeService({
      projectId: 'firebase-project',
      clientEmail: 'service@example.test',
      privateKey: 'line one\\nline two',
    });

    expect(initializeApp).not.toHaveBeenCalled();
    expect(service.getFirestore()).toBe(service.getFirestore());
    expect(initializeApp).toHaveBeenCalledTimes(1);
    expect(getFirestore).toHaveBeenCalledTimes(1);
    expect(cert).toHaveBeenCalledWith({
      projectId: 'firebase-project',
      clientEmail: 'service@example.test',
      privateKey: 'line one\nline two',
    });
  });

  it('serializes timestamps, references, geopoints, nested maps, arrays, and buffers', () => {
    const service = makeService();
    const serialized = service.serializeFirestoreData({
      createdAt: new (Timestamp as unknown as new (date: Date) => Timestamp)(
        new Date('2026-01-02T03:04:05.000Z'),
      ),
      owner: new (
        DocumentReference as unknown as new (path: string) => DocumentReference
      )('users/u1'),
      location: new GeoPoint(13.9, 33.8),
      nested: [{ bytes: Buffer.from('hello') }],
    });

    expect(serialized).toEqual({
      createdAt: '2026-01-02T03:04:05.000Z',
      owner: 'users/u1',
      location: { latitude: 13.9, longitude: 33.8 },
      nested: [{ bytes: Buffer.from('hello').toString('base64') }],
    });
  });

  it('removes heavy base64 fields recursively while retaining metadata', () => {
    const service = makeService();

    expect(
      service.stripHeavyFields({
        dataBase64: 'document-content',
        attachmentBase64: 'attachment-content',
        hasAttachment: true,
        nested: [{ dataBase64: 'nested-content', byteSize: 12 }],
      }),
    ).toEqual({
      hasAttachment: true,
      nested: [{ byteSize: 12 }],
    });
  });
});
