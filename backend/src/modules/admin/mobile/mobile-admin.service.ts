import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { FieldValue } from 'firebase-admin/firestore';
import { FirebaseService } from 'src/modules/firebase/firebase.service';
import { MobileAuditService } from './mobile-audit.service';
import { MobileListQueryDto, UpdateMobileConfigDto } from './mobile-admin.dto';

const SCAN_LIMIT = 5000;
const DETAIL_PAYLOAD_LIMIT = 250_000;
const CONFIG_FIELDS = [
  'minSupportedVersionCode',
  'recommendedVersionCode',
  'directUpdaterEnabled',
  'bugReportingEnabled',
  'announcementTitle',
  'announcementBody',
  'supportEmail',
] as const;

type PlainRecord = Record<string, any>;

@Injectable()
export class MobileAdminService {
  constructor(
    private readonly firebaseService: FirebaseService,
    private readonly auditService: MobileAuditService,
  ) {}

  async getStatus() {
    const status = this.firebaseService.getStatus();
    if (!status.configured) return { ...status, connected: false };

    try {
      await this.firebaseService
        .getFirestore()
        .collection('platformConfig')
        .doc('public')
        .get();
      return { ...this.firebaseService.getStatus(), connected: true };
    } catch {
      const currentStatus = this.firebaseService.getStatus();
      return {
        ...currentStatus,
        connected: false,
        lastError:
          currentStatus.lastError || 'Firebase connectivity check failed',
      };
    }
  }

  async listUsers(query: MobileListQueryDto) {
    query = this.normalizeQuery(query);
    const firestore = this.firebaseService.getFirestore();
    const snapshot = await firestore
      .collection('users')
      .limit(SCAN_LIMIT + 1)
      .get();
    const scanned: PlainRecord[] = snapshot.docs
      .slice(0, SCAN_LIMIT)
      .map((doc) => ({
        ...this.asRecord(this.serializeAdminData(doc.data())),
        id: doc.id,
        uid: doc.id,
      }));
    const filtered = scanned.filter((user) => {
      if (!query.search) return true;
      const search = query.search.toLowerCase();
      return [user.email, user.displayName, user.name].some((value) =>
        String(value || '')
          .toLowerCase()
          .includes(search),
      );
    });
    const sorted = this.sortForList(
      filtered,
      query,
      ['createdAt', 'updatedAt', 'email', 'displayName', 'name', 'id'],
      ['createdAt'],
    );
    return {
      users: this.page(sorted, query),
      count: filtered.length,
      page: query.page,
      perPage: query.perPage,
      truncated: snapshot.docs.length > SCAN_LIMIT,
    };
  }

  async getUser(uid: string) {
    this.assertDocumentId(uid);
    const firestore = this.firebaseService.getFirestore();
    const userRef = firestore.collection('users').doc(uid);
    const userSnapshot = await userRef.get();
    if (!userSnapshot.exists)
      throw new NotFoundException('Mobile user not found');

    const [
      documents,
      applications,
      profile,
      settings,
      recentDocuments,
      recentApplications,
    ] = await Promise.all([
      this.countCollection(userRef.collection('documents')),
      this.countCollection(userRef.collection('applications')),
      this.countCollection(userRef.collection('profile')),
      this.countCollection(userRef.collection('settings')),
      this.getRecent(userRef.collection('documents')),
      this.getRecent(userRef.collection('applications')),
    ]);
    const user = this.asRecord(this.serializeAdminData(userSnapshot.data()));

    return {
      user: { ...user, id: uid, uid },
      counts: { documents, applications, profile, settings },
      profilePresent: profile > 0,
      settingsPresent: settings > 0,
      lastUpdated: user.updatedAt || user.createdAt || null,
      recentDocuments,
      recentApplications,
    };
  }

  async deleteUser(uid: string, actorUid: string) {
    this.assertDocumentId(uid);
    const firestore = this.firebaseService.getFirestore();
    const userRef = firestore.collection('users').doc(uid);
    const snapshot = await userRef.get();
    if (!snapshot.exists) throw new NotFoundException('Mobile user not found');

    const [documents, applications, profile, settings, media, secrets] =
      await Promise.all(
        [
          'documents',
          'applications',
          'profile',
          'settings',
          'media',
          'secrets',
        ].map((name) => this.countCollection(userRef.collection(name))),
      );
    const counts = {
      documents,
      applications,
      profile,
      settings,
      media,
      secrets,
    };
    const email = snapshot.data()?.email || null;

    await firestore.recursiveDelete(userRef);
    await this.auditService.record(
      actorUid,
      'mobile.user.delete',
      `users/${uid}`,
      {
        counts,
        email,
      },
    );

    return { deleted: true, uid, counts };
  }

  async listDocuments(query: MobileListQueryDto) {
    query = this.normalizeQuery(query);
    const snapshot = await this.firebaseService
      .getFirestore()
      .collectionGroup('documents')
      .limit(SCAN_LIMIT + 1)
      .get();
    const scanned: PlainRecord[] = snapshot.docs
      .slice(0, SCAN_LIMIT)
      .map((doc) => {
        const userId = doc.ref.parent.parent?.id || '';
        const data = this.asRecord(
          this.firebaseService.stripHeavyFields(
            this.firebaseService.serializeFirestoreData(doc.data()),
          ),
        );
        return {
          ...data,
          id: `${userId}:${doc.id}`,
          documentId: doc.id,
          userId,
        };
      });
    const filtered = scanned.filter((document) => {
      if (query.userId && document.userId !== query.userId) return false;
      if (
        query.type &&
        String(document.type || document.documentType || '').toLowerCase() !==
          query.type.toLowerCase()
      ) {
        return false;
      }
      if (
        query.status &&
        String(document.status || '').toLowerCase() !==
          query.status.toLowerCase()
      ) {
        return false;
      }
      return this.matchesSearch(document, query.search, ['title']);
    });
    const sorted = this.sortForList(
      filtered,
      query,
      ['updatedAt', 'createdAt', 'title', 'status', 'type', 'id'],
      ['updatedAt', 'createdAt'],
    );
    return {
      documents: this.page(sorted, query),
      count: filtered.length,
      page: query.page,
      perPage: query.perPage,
      truncated: snapshot.docs.length > SCAN_LIMIT,
    };
  }

  async getDocument(userId: string, documentId: string) {
    this.assertDocumentId(userId);
    this.assertDocumentId(documentId);
    const snapshot = await this.firebaseService
      .getFirestore()
      .collection('users')
      .doc(userId)
      .collection('documents')
      .doc(documentId)
      .get();
    if (!snapshot.exists)
      throw new NotFoundException('Mobile document not found');

    const data = this.firebaseService.stripHeavyFields(
      this.firebaseService.serializeFirestoreData(snapshot.data()),
    );
    return {
      document: this.limitPayload({
        ...this.asRecord(data),
        id: `${userId}:${documentId}`,
        documentId,
        userId,
      }),
    };
  }

  async listApplications(query: MobileListQueryDto) {
    query = this.normalizeQuery(query);
    const snapshot = await this.firebaseService
      .getFirestore()
      .collectionGroup('applications')
      .limit(SCAN_LIMIT + 1)
      .get();
    const scanned: PlainRecord[] = snapshot.docs
      .slice(0, SCAN_LIMIT)
      .map((doc) => {
        const userId = doc.ref.parent.parent?.id || '';
        const data = this.asRecord(this.serializeAdminData(doc.data()));
        return {
          ...data,
          id: `${userId}:${doc.id}`,
          applicationId: doc.id,
          userId,
        };
      });
    const filtered = scanned.filter((application) => {
      if (query.userId && application.userId !== query.userId) return false;
      if (
        query.status &&
        String(application.status || '').toLowerCase() !==
          query.status.toLowerCase()
      ) {
        return false;
      }
      return this.matchesSearch(application, query.search, [
        'position',
        'organization',
        'organisation',
      ]);
    });
    const sorted = this.sortForList(
      filtered,
      query,
      [
        'updatedAt',
        'createdAt',
        'position',
        'organization',
        'organisation',
        'status',
        'id',
      ],
      ['updatedAt', 'createdAt'],
    );
    return {
      applications: this.page(sorted, query),
      count: filtered.length,
      page: query.page,
      perPage: query.perPage,
      truncated: snapshot.docs.length > SCAN_LIMIT,
    };
  }

  async getApplication(userId: string, applicationId: string) {
    this.assertDocumentId(userId);
    this.assertDocumentId(applicationId);
    const snapshot = await this.firebaseService
      .getFirestore()
      .collection('users')
      .doc(userId)
      .collection('applications')
      .doc(applicationId)
      .get();
    if (!snapshot.exists) {
      throw new NotFoundException('Mobile application not found');
    }

    const data = this.asRecord(this.serializeAdminData(snapshot.data()));
    return {
      application: {
        ...data,
        id: `${userId}:${applicationId}`,
        applicationId,
        userId,
      },
    };
  }

  async listReleases(query: MobileListQueryDto) {
    query = this.normalizeQuery(query);
    const snapshot = await this.firebaseService
      .getFirestore()
      .collection('releases')
      .limit(SCAN_LIMIT + 1)
      .get();
    const scanned: PlainRecord[] = snapshot.docs
      .slice(0, SCAN_LIMIT)
      .map((doc) => ({
        ...this.asRecord(this.serializeAdminData(doc.data())),
        id: doc.id,
      }));
    const filtered = scanned.filter((release) =>
      this.matchesSearch(release, query.search, [
        'versionName',
        'name',
        'notes',
      ]),
    );
    const sorted = this.sortForList(
      filtered,
      query,
      ['publishedAt', 'versionCode', 'versionName', 'name', 'id'],
      ['publishedAt', 'versionCode'],
    );
    return {
      releases: this.page(sorted, query),
      count: filtered.length,
      page: query.page,
      perPage: query.perPage,
      truncated: snapshot.docs.length > SCAN_LIMIT,
    };
  }

  async getRelease(id: string) {
    this.assertDocumentId(id);
    const snapshot = await this.firebaseService
      .getFirestore()
      .collection('releases')
      .doc(id)
      .get();
    if (!snapshot.exists)
      throw new NotFoundException('Mobile release not found');

    return {
      release: {
        ...this.asRecord(this.serializeAdminData(snapshot.data())),
        id,
      },
    };
  }

  async getConfig() {
    const snapshot = await this.firebaseService
      .getFirestore()
      .collection('platformConfig')
      .doc('public')
      .get();
    const config = snapshot.exists
      ? this.asRecord(this.serializeAdminData(snapshot.data()))
      : {};
    return { config: { ...config, id: 'public' } };
  }

  async updateConfig(dto: UpdateMobileConfigDto, actorUid: string) {
    const fields = Object.fromEntries(
      CONFIG_FIELDS.filter((key) => dto[key] !== undefined).map((key) => [
        key,
        dto[key],
      ]),
    );
    if (!Object.keys(fields).length) {
      throw new BadRequestException(
        'At least one allowed config field is required',
      );
    }

    await this.firebaseService
      .getFirestore()
      .collection('platformConfig')
      .doc('public')
      .set(
        { ...fields, updatedAt: FieldValue.serverTimestamp() },
        { merge: true },
      );
    await this.auditService.record(
      actorUid,
      'mobile.config.update',
      'platformConfig/public',
      { changedFields: Object.keys(fields) },
    );

    return this.getConfig();
  }

  async listBugReports(query: MobileListQueryDto) {
    query = this.normalizeQuery(query);
    const snapshot = await this.firebaseService
      .getFirestore()
      .collection('bugReports')
      .limit(SCAN_LIMIT + 1)
      .get();
    const scanned: PlainRecord[] = snapshot.docs
      .slice(0, SCAN_LIMIT)
      .map((doc) => ({
        ...this.asRecord(
          this.firebaseService.stripHeavyFields(
            this.firebaseService.serializeFirestoreData(doc.data()),
          ),
        ),
        id: doc.id,
      }));
    const filtered = scanned.filter((report) => {
      if (
        query.status &&
        String(report.status || '').toLowerCase() !== query.status.toLowerCase()
      ) {
        return false;
      }
      if (
        query.category &&
        String(report.category || '').toLowerCase() !==
          query.category.toLowerCase()
      ) {
        return false;
      }
      if (
        query.version &&
        String(report.version || '').toLowerCase() !==
          query.version.toLowerCase()
      ) {
        return false;
      }
      return this.matchesSearch(report, query.search, [
        'title',
        'description',
        'category',
        'version',
      ]);
    });
    const sorted = this.sortForList(
      filtered,
      query,
      ['createdAt', 'status', 'category', 'version', 'id'],
      ['createdAt'],
    );
    return {
      bugReports: this.page(sorted, query),
      count: filtered.length,
      page: query.page,
      perPage: query.perPage,
      truncated: snapshot.docs.length > SCAN_LIMIT,
    };
  }

  async getBugReport(id: string) {
    this.assertDocumentId(id);
    const snapshot = await this.firebaseService
      .getFirestore()
      .collection('bugReports')
      .doc(id)
      .get();
    if (!snapshot.exists) throw new NotFoundException('Bug report not found');
    return {
      bugReport: this.limitPayload({
        ...this.asRecord(
          this.firebaseService.stripHeavyFields(
            this.firebaseService.serializeFirestoreData(snapshot.data()),
          ),
        ),
        id,
      }),
    };
  }

  async updateBugReportStatus(
    id: string,
    status: 'submitted' | 'triaged' | 'resolved',
    actorUid: string,
  ) {
    this.assertDocumentId(id);
    const firestore = this.firebaseService.getFirestore();
    const reportRef = firestore.collection('bugReports').doc(id);
    const snapshot = await reportRef.get();
    if (!snapshot.exists) throw new NotFoundException('Bug report not found');

    await reportRef.update({ status, updatedAt: FieldValue.serverTimestamp() });
    await this.auditService.record(
      actorUid,
      'mobile.bug-report.status.update',
      `bugReports/${id}`,
      { from: snapshot.data()?.status || null, to: status },
    );
    return this.getBugReport(id);
  }

  async listAuditLogs(query: MobileListQueryDto) {
    query = this.normalizeQuery(query);
    const snapshot = await this.firebaseService
      .getFirestore()
      .collection('adminAuditLogs')
      .limit(SCAN_LIMIT + 1)
      .get();
    const scanned: PlainRecord[] = snapshot.docs
      .slice(0, SCAN_LIMIT)
      .map((doc) => ({
        ...this.asRecord(this.serializeAdminData(doc.data())),
        id: doc.id,
      }));
    const filtered = scanned.filter((entry) => {
      if (query.actorUid && entry.actorUid !== query.actorUid) return false;
      if (query.action && entry.action !== query.action) return false;
      if (
        query.targetPath &&
        !String(entry.targetPath || '').includes(query.targetPath)
      ) {
        return false;
      }
      return this.isWithinDateRange(entry.createdAt, query.from, query.to);
    });
    const sorted = this.sortForList(
      filtered,
      query,
      ['createdAt', 'actorUid', 'action', 'targetPath', 'id'],
      ['createdAt'],
    );
    return {
      auditLogs: this.page(sorted, query),
      count: filtered.length,
      page: query.page,
      perPage: query.perPage,
      truncated: snapshot.docs.length > SCAN_LIMIT,
    };
  }

  private async getRecent(collection: any): Promise<PlainRecord[]> {
    const snapshot = await collection.limit(50).get();
    return this.sortRecords(
      snapshot.docs.map((doc) => ({
        ...this.asRecord(
          this.firebaseService.stripHeavyFields(
            this.firebaseService.serializeFirestoreData(doc.data()),
          ),
        ),
        id: doc.id,
      })),
      'updatedAt',
      'createdAt',
    ).slice(0, 5);
  }

  private async countCollection(collection: any): Promise<number> {
    if (typeof collection.count === 'function') {
      const result = await collection.count().get();
      return Number(result.data().count || 0);
    }
    const snapshot = await collection.get();
    return snapshot.size;
  }

  private page<T>(records: T[], query: MobileListQueryDto): T[] {
    const page = Math.max(1, Number(query.page) || 1);
    const perPage = Math.min(100, Math.max(1, Number(query.perPage) || 25));
    return records.slice((page - 1) * perPage, page * perPage);
  }

  private normalizeQuery(query: MobileListQueryDto): MobileListQueryDto {
    const normalized = { ...query };
    if (query.filter) {
      let filters: unknown;
      try {
        filters = JSON.parse(query.filter);
      } catch {
        throw new BadRequestException('filter must be a JSON object');
      }
      if (!filters || typeof filters !== 'object' || Array.isArray(filters)) {
        throw new BadRequestException('filter must be a JSON object');
      }

      const allowedFilters = new Set([
        'search',
        'q',
        'userId',
        'type',
        'status',
        'category',
        'version',
        'from',
        'to',
        'action',
        'targetPath',
        'actorUid',
      ]);
      for (const [rawKey, value] of Object.entries(filters)) {
        if (!allowedFilters.has(rawKey)) {
          throw new BadRequestException(`Unsupported mobile filter: ${rawKey}`);
        }
        if (value === null || value === undefined) continue;
        if (!['string', 'number', 'boolean'].includes(typeof value)) {
          throw new BadRequestException(
            `Invalid mobile filter value: ${rawKey}`,
          );
        }
        const key = rawKey === 'q' ? 'search' : rawKey;
        if (normalized[key] === undefined) normalized[key] = String(value);
      }
    }
    this.assertValidDateRange(normalized);
    return normalized;
  }

  private assertValidDateRange(query: MobileListQueryDto): void {
    const from = query.from ? Date.parse(query.from) : undefined;
    const to = query.to ? this.dateRangeEnd(query.to) : undefined;
    if (query.from && !Number.isFinite(from)) {
      throw new BadRequestException('from must be a valid ISO date');
    }
    if (query.to && !Number.isFinite(to)) {
      throw new BadRequestException('to must be a valid ISO date');
    }
    if (from !== undefined && to !== undefined && from >= to) {
      throw new BadRequestException('from must be on or before to');
    }
  }

  private isWithinDateRange(
    value: unknown,
    from?: string,
    to?: string,
  ): boolean {
    if (!from && !to) return true;
    const timestamp = this.dateValue(value);
    if (!timestamp) return false;
    if (from && timestamp < Date.parse(from)) return false;
    if (to && timestamp >= this.dateRangeEnd(to)) return false;
    return true;
  }

  private dateRangeEnd(value: string): number {
    const parsed = Date.parse(value);
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      return parsed + 24 * 60 * 60 * 1000;
    }
    return parsed + 1;
  }

  private sortForList(
    records: PlainRecord[],
    query: MobileListQueryDto,
    allowedFields: string[],
    defaultFields: string[],
  ): PlainRecord[] {
    const field = allowedFields.includes(query.sort || '')
      ? query.sort
      : undefined;
    const fields = field ? [field] : defaultFields;
    const direction = field && query.order === 'ASC' ? 1 : -1;

    return [...records].sort((a, b) => {
      for (const sortField of fields) {
        const comparison = this.compareSortValues(
          a[sortField],
          b[sortField],
          sortField,
          direction,
        );
        if (comparison) return comparison;
      }
      return 0;
    });
  }

  private compareSortValues(
    left: unknown,
    right: unknown,
    field: string,
    direction: number,
  ): number {
    if (left === right) return 0;
    if (left === null || left === undefined) return 1;
    if (right === null || right === undefined) return -1;

    let comparison: number;
    if (/At$/.test(field)) {
      comparison = this.dateValue(left) - this.dateValue(right);
    } else if (typeof left === 'number' && typeof right === 'number') {
      comparison = left - right;
    } else {
      comparison = String(left).localeCompare(String(right), undefined, {
        numeric: true,
        sensitivity: 'base',
      });
    }
    return comparison * direction;
  }

  private sortRecords(
    records: PlainRecord[],
    ...fields: string[]
  ): PlainRecord[] {
    return [...records].sort((a, b) => {
      for (const field of fields) {
        const difference = this.dateValue(b[field]) - this.dateValue(a[field]);
        if (difference) return difference;
      }
      return 0;
    });
  }

  private dateValue(value: unknown): number {
    if (!value) return 0;
    const date = value instanceof Date ? value : new Date(String(value));
    const time = date.getTime();
    return Number.isNaN(time) ? 0 : time;
  }

  private matchesSearch(
    record: PlainRecord,
    search: string | undefined,
    fields: string[],
  ): boolean {
    if (!search) return true;
    const needle = search.toLowerCase();
    return fields.some((field) =>
      String(record[field] || '')
        .toLowerCase()
        .includes(needle),
    );
  }

  private serializeAdminData(value: unknown): unknown {
    return this.firebaseService.stripHeavyFields(
      this.firebaseService.serializeFirestoreData(value),
    );
  }

  private asRecord(value: unknown): PlainRecord {
    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as PlainRecord)
      : {};
  }

  private assertDocumentId(value: string): void {
    if (!value || value.includes('/')) {
      throw new BadRequestException('Invalid Firestore document ID');
    }
  }

  private limitPayload(value: unknown): unknown {
    let remaining = DETAIL_PAYLOAD_LIMIT;
    const truncate = (input: unknown): unknown => {
      if (typeof input === 'string') {
        if (input.length <= remaining) {
          remaining -= input.length;
          return input;
        }
        const result = `${input.slice(0, Math.max(0, remaining))}…[truncated]`;
        remaining = 0;
        return result;
      }
      if (Array.isArray(input)) {
        const output: unknown[] = [];
        for (const item of input) {
          if (remaining <= 0) {
            output.push('[truncated]');
            break;
          }
          output.push(truncate(item));
        }
        return output;
      }
      if (input && typeof input === 'object') {
        const output: PlainRecord = {};
        for (const [key, item] of Object.entries(input)) {
          if (remaining <= 0) {
            output.truncated = true;
            break;
          }
          remaining -= key.length;
          output[key] = truncate(item);
        }
        return output;
      }
      remaining -= 8;
      return input;
    };

    return truncate(value);
  }
}
