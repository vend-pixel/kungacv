import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  App,
  applicationDefault,
  cert,
  getApps,
  initializeApp,
} from 'firebase-admin/app';
import {
  DocumentReference,
  Firestore,
  GeoPoint,
  getFirestore,
  Timestamp,
} from 'firebase-admin/firestore';
import {
  FirebaseConfig,
  isFirebaseConfigured,
  normalizeFirebasePrivateKey,
  parseFirebaseServiceAccountJson,
} from '../../../config/app.config';

export interface FirebaseStatus {
  configured: boolean;
  projectId?: string;
  databaseId?: string;
  lastError?: string;
}

@Injectable()
export class FirebaseService {
  private firebaseApp?: App;
  private firestore?: Firestore;
  private lastError?: string;

  constructor(private readonly configService: ConfigService) {}

  isConfigured(): boolean {
    return isFirebaseConfigured(this.getFirebaseConfig());
  }

  getStatus(): FirebaseStatus {
    const config = this.getFirebaseConfig();
    const serviceAccount = parseFirebaseServiceAccountJson(
      config.serviceAccountJson,
    );
    const status: FirebaseStatus = {
      configured: isFirebaseConfigured(config),
    };
    const projectId = config.projectId || serviceAccount?.project_id;

    if (projectId) status.projectId = projectId;
    if (config.databaseId) status.databaseId = config.databaseId;
    if (this.lastError) status.lastError = this.lastError;

    return status;
  }

  getFirestore(): Firestore {
    if (this.firestore) return this.firestore;

    const config = this.getFirebaseConfig();
    if (!isFirebaseConfigured(config)) {
      throw new ServiceUnavailableException({
        message: 'Firebase is not configured',
        configured: false,
      });
    }

    try {
      const app = this.getFirebaseApp(config);
      this.firestore = getFirestore(app);
      if (config.databaseId) {
        this.firestore.settings({ databaseId: config.databaseId });
      }
      this.lastError = undefined;
      return this.firestore;
    } catch {
      this.lastError = 'Firebase Admin could not be initialized';
      throw new ServiceUnavailableException({
        message: 'Firebase is unavailable',
        configured: true,
      });
    }
  }

  serializeFirestoreData(value: unknown): unknown {
    if (
      value === null ||
      value === undefined ||
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean'
    ) {
      return value;
    }

    if (value instanceof Timestamp) return value.toDate().toISOString();
    if (value instanceof DocumentReference) return value.path;
    if (value instanceof GeoPoint) {
      return { latitude: value.latitude, longitude: value.longitude };
    }
    if (value instanceof Date) return value.toISOString();
    if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
      return Buffer.from(value).toString('base64');
    }
    if (Array.isArray(value)) {
      return value.map((item) => this.serializeFirestoreData(item));
    }

    if (typeof value === 'object') {
      return Object.fromEntries(
        Object.entries(value as Record<string, unknown>).map(([key, item]) => [
          key,
          this.serializeFirestoreData(item),
        ]),
      );
    }

    return value;
  }

  stripHeavyFields(value: unknown): unknown {
    if (Array.isArray(value)) {
      return value.map((item) => this.stripHeavyFields(item));
    }
    if (!value || typeof value !== 'object') return value;
    if (value instanceof Date || Buffer.isBuffer(value)) return value;

    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([key]) => !['dataBase64', 'attachmentBase64'].includes(key))
        .map(([key, item]) => [key, this.stripHeavyFields(item)]),
    );
  }

  private getFirebaseConfig(): FirebaseConfig {
    return this.configService.get<FirebaseConfig>('firebase') || {};
  }

  private getFirebaseApp(config: FirebaseConfig): App {
    if (this.firebaseApp) return this.firebaseApp;

    const appName = 'kungacv-admin-firestore';
    const existingApp = getApps().find((app) => app.name === appName);
    if (existingApp) {
      this.firebaseApp = existingApp;
      return existingApp;
    }

    const serviceAccount = parseFirebaseServiceAccountJson(
      config.serviceAccountJson,
    );
    const projectId = config.projectId || serviceAccount?.project_id;
    let credential;

    if (serviceAccount) {
      credential = cert({
        projectId: serviceAccount.project_id,
        clientEmail: serviceAccount.client_email,
        privateKey: serviceAccount.private_key,
      });
    } else if (config.projectId && config.clientEmail && config.privateKey) {
      credential = cert({
        projectId: config.projectId,
        clientEmail: config.clientEmail,
        privateKey: normalizeFirebasePrivateKey(config.privateKey),
      });
    } else if (config.credentialsPath) {
      credential = cert(config.credentialsPath);
    } else if (config.useApplicationDefaultCredentials) {
      credential = applicationDefault();
    } else {
      throw new Error('Firebase credentials are incomplete');
    }

    this.firebaseApp = initializeApp({ credential, projectId }, appName);
    return this.firebaseApp;
  }
}
