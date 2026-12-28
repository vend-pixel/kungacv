import { MobileAdminService } from './mobile-admin.service';

const stripHeavyFields = (value: any): any => {
  if (Array.isArray(value)) return value.map(stripHeavyFields);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !['dataBase64', 'attachmentBase64'].includes(key))
      .map(([key, item]) => [key, stripHeavyFields(item)]),
  );
};

const buildService = (firestore: any) => {
  const firebaseService = {
    getStatus: jest.fn(() => ({ configured: true })),
    getFirestore: jest.fn(() => firestore),
    serializeFirestoreData: jest.fn((value) => value),
    stripHeavyFields: jest.fn(stripHeavyFields),
  };
  const auditService = { record: jest.fn().mockResolvedValue(undefined) };
  return {
    service: new MobileAdminService(
      firebaseService as any,
      auditService as any,
    ),
    firebaseService,
    auditService,
  };
};

describe('MobileAdminService', () => {
  it('reports Firebase connectivity without exposing credentials', async () => {
    const firestore = {
      collection: jest.fn(() => ({
        doc: jest.fn(() => ({
          get: jest.fn().mockResolvedValue({ exists: false }),
        })),
      })),
    };
    const { service } = buildService(firestore);

    await expect(service.getStatus()).resolves.toMatchObject({
      configured: true,
      connected: true,
    });

    const unavailableService = new MobileAdminService(
      {
        getStatus: jest.fn(() => ({
          configured: true,
          projectId: 'project-1',
        })),
        getFirestore: jest.fn(() => {
          throw new Error('credential detail must not be exposed');
        }),
      } as any,
      { record: jest.fn() } as any,
    );
    await expect(unavailableService.getStatus()).resolves.toMatchObject({
      configured: true,
      projectId: 'project-1',
      connected: false,
      lastError: 'Firebase connectivity check failed',
    });
  });

  it('lists users with email/display-name search and pagination', async () => {
    const firestore = {
      collection: jest.fn(() => ({
        limit: jest.fn(() => ({
          get: jest.fn().mockResolvedValue({
            docs: [
              {
                id: 'user-1',
                data: () => ({
                  email: 'jane@example.org',
                  displayName: 'Jane',
                }),
              },
              {
                id: 'user-2',
                data: () => ({ email: 'bob@example.org', displayName: 'Bob' }),
              },
            ],
          }),
        })),
      })),
    };
    const { service } = buildService(firestore);

    const result = await service.listUsers({
      page: 1,
      perPage: 1,
      filter: JSON.stringify({ search: 'jane' }),
      sort: 'displayName',
      order: 'ASC',
    } as any);

    expect(result).toMatchObject({
      count: 1,
      users: [{ id: 'user-1', uid: 'user-1', displayName: 'Jane' }],
      truncated: false,
    });
  });

  it('returns mobile user details with subcollection counts and recent records', async () => {
    const recentDocument = {
      id: 'doc-1',
      data: () => ({
        title: 'Recent CV',
        createdAt: '2026-12-20T00:00:00.000Z',
      }),
    };
    const userRef = {
      get: jest.fn().mockResolvedValue({
        exists: true,
        data: () => ({
          email: 'jane@example.org',
          createdAt: '2026-12-01T00:00:00.000Z',
        }),
      }),
      collection: jest.fn((name: string) => ({
        count: jest.fn(() => ({
          get: jest.fn().mockResolvedValue({
            data: () => ({
              count: name === 'documents' ? 2 : name === 'applications' ? 1 : 0,
            }),
          }),
        })),
        limit: jest.fn(() => ({
          get: jest.fn().mockResolvedValue({
            docs: name === 'documents' ? [recentDocument] : [],
          }),
        })),
      })),
    };
    const firestore = {
      collection: jest.fn(() => ({ doc: jest.fn(() => userRef) })),
    };
    const { service } = buildService(firestore);

    const result = await service.getUser('user-1');

    expect(result).toMatchObject({
      user: { id: 'user-1', uid: 'user-1', email: 'jane@example.org' },
      counts: { documents: 2, applications: 1, profile: 0, settings: 0 },
      profilePresent: false,
      settingsPresent: false,
      recentDocuments: [{ id: 'doc-1', title: 'Recent CV' }],
      recentApplications: [],
    });
  });

  it('lists sanitized collection-group documents with derived user IDs and filters', async () => {
    const firestore = {
      collectionGroup: jest.fn(() => ({
        limit: jest.fn(() => ({
          get: jest.fn().mockResolvedValue({
            docs: [
              {
                id: 'doc-1',
                ref: { parent: { parent: { id: 'user-1' } } },
                data: () => ({
                  title: 'Resume Draft',
                  type: 'cv',
                  status: 'draft',
                  dataBase64: 'large payload',
                  createdAt: '2026-12-20T00:00:00.000Z',
                }),
              },
            ],
          }),
        })),
      })),
    };
    const { service } = buildService(firestore);

    const result = await service.listDocuments({
      page: 1,
      perPage: 10,
      userId: 'user-1',
      type: 'cv',
      status: 'draft',
      search: 'resume',
    } as any);

    expect(result).toMatchObject({
      count: 1,
      documents: [
        {
          id: 'user-1:doc-1',
          documentId: 'doc-1',
          userId: 'user-1',
          title: 'Resume Draft',
        },
      ],
      truncated: false,
    });
    expect(result.documents[0]).not.toHaveProperty('dataBase64');
  });

  it('deletes the entire mobile user subtree and audits the authenticated actor', async () => {
    const userRef = {
      get: jest.fn().mockResolvedValue({
        exists: true,
        data: () => ({ email: 'mobile@example.org' }),
      }),
      collection: jest.fn(() => ({
        count: jest.fn(() => ({
          get: jest.fn().mockResolvedValue({ data: () => ({ count: 2 }) }),
        })),
      })),
    };
    const firestore = {
      collection: jest.fn(() => ({ doc: jest.fn(() => userRef) })),
      recursiveDelete: jest.fn().mockResolvedValue(undefined),
    };
    const { service, auditService } = buildService(firestore);

    const result = await service.deleteUser('user-1', 'admin-7');

    expect(firestore.recursiveDelete).toHaveBeenCalledWith(userRef);
    expect(auditService.record).toHaveBeenCalledWith(
      'admin-7',
      'mobile.user.delete',
      'users/user-1',
      expect.objectContaining({ email: 'mobile@example.org' }),
    );
    expect(result).toMatchObject({ deleted: true, uid: 'user-1' });
  });

  it('updates only allowlisted public config fields and records the mutation', async () => {
    const configRef = {
      set: jest.fn().mockResolvedValue(undefined),
      get: jest.fn().mockResolvedValue({
        exists: true,
        data: () => ({
          announcementTitle: 'Update available',
          updatedAt: '2026-12-28T00:00:00.000Z',
        }),
      }),
    };
    const firestore = {
      collection: jest.fn(() => ({ doc: jest.fn(() => configRef) })),
    };
    const { service, auditService } = buildService(firestore);

    const result = await service.updateConfig(
      { announcementTitle: 'Update available' } as any,
      'admin-9',
    );

    expect(configRef.set).toHaveBeenCalledWith(
      expect.objectContaining({ announcementTitle: 'Update available' }),
      { merge: true },
    );
    expect(auditService.record).toHaveBeenCalledWith(
      'admin-9',
      'mobile.config.update',
      'platformConfig/public',
      { changedFields: ['announcementTitle'] },
    );
    expect((result.config as any).announcementTitle).toBe('Update available');
    expect((result.config as any).updatedAt).toBe('2026-12-28T00:00:00.000Z');
  });

  it('filters bug reports by category and app version', async () => {
    const firestore = {
      collection: jest.fn(() => ({
        limit: jest.fn(() => ({
          get: jest.fn().mockResolvedValue({
            docs: [
              {
                id: 'report-1',
                data: () => ({ category: 'crash', version: '1.2.0' }),
              },
              {
                id: 'report-2',
                data: () => ({ category: 'sync', version: '1.2.0' }),
              },
              {
                id: 'report-3',
                data: () => ({ category: 'crash', version: '1.1.0' }),
              },
            ],
          }),
        })),
      })),
    };
    const { service } = buildService(firestore);

    const result = await service.listBugReports({
      page: 1,
      perPage: 25,
      filter: JSON.stringify({ category: 'CRASH', version: '1.2.0' }),
    } as any);

    expect(result).toMatchObject({
      count: 1,
      bugReports: [{ id: 'report-1', category: 'crash', version: '1.2.0' }],
    });
  });

  it('filters audit logs by an inclusive date-only range', async () => {
    const firestore = {
      collection: jest.fn(() => ({
        limit: jest.fn(() => ({
          get: jest.fn().mockResolvedValue({
            docs: [
              {
                id: 'log-1',
                data: () => ({ createdAt: '2026-12-01T23:59:59.000Z' }),
              },
              {
                id: 'log-2',
                data: () => ({ createdAt: '2026-12-02T23:59:59.000Z' }),
              },
              {
                id: 'log-3',
                data: () => ({ createdAt: '2026-12-03T00:00:00.000Z' }),
              },
            ],
          }),
        })),
      })),
    };
    const { service } = buildService(firestore);

    const result = await service.listAuditLogs({
      page: 1,
      perPage: 25,
      filter: JSON.stringify({ from: '2026-12-02', to: '2026-12-02' }),
    } as any);

    expect(result).toMatchObject({
      count: 1,
      auditLogs: [{ id: 'log-2' }],
    });
  });

  it('moves a bug report status and writes a status-change audit record', async () => {
    const reportRef = {
      get: jest.fn().mockResolvedValue({
        exists: true,
        data: () => ({ status: 'submitted', title: 'Export issue' }),
      }),
      update: jest.fn().mockResolvedValue(undefined),
    };
    const firestore = {
      collection: jest.fn(() => ({ doc: jest.fn(() => reportRef) })),
    };
    const { service, auditService } = buildService(firestore);

    const result = await service.updateBugReportStatus(
      'report-1',
      'triaged',
      'admin-3',
    );

    expect(reportRef.update).toHaveBeenCalled();
    expect(auditService.record).toHaveBeenCalledWith(
      'admin-3',
      'mobile.bug-report.status.update',
      'bugReports/report-1',
      { from: 'submitted', to: 'triaged' },
    );
    expect(result.bugReport).toMatchObject({
      id: 'report-1',
      title: 'Export issue',
    });
  });
});
