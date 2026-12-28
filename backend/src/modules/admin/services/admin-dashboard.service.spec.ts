import { AdminDashboardService } from './admin-dashboard.service';

type Filter = { field: string; operator: string; value: any };

type Query = {
  where: jest.Mock;
  count: jest.Mock;
  select: jest.Mock;
  limit: jest.Mock;
  get: jest.Mock;
};

const makeFirestore = (
  options: {
    failMobileReads?: boolean;
    revenuePayments?: Array<{ currency: string; amount: number }>;
  } = {},
) => {
  const collectionNames: string[] = [];
  const collectionGroupNames: string[] = [];
  const queryOperations: Array<{
    operation: string;
    args: any[];
    name: string;
  }> = [];
  const revenuePayments = options.revenuePayments || [
    { currency: 'MWK', amount: 25000 },
    { currency: 'USD', amount: 10 },
    { currency: 'MWK', amount: 5000 },
  ];

  const countFor = (name: string, filters: Filter[]) => {
    const has = (field: string, operator: string, value?: any) =>
      filters.some(
        (filter) =>
          filter.field === field &&
          filter.operator === operator &&
          (value === undefined || filter.value === value),
      );
    const lowerBound = filters.find(
      (filter) => filter.field === 'createdAt' && filter.operator === '>=',
    )?.value;
    const date = lowerBound?.toDate?.().toISOString().slice(0, 10);
    const isToday = date === new Date().toISOString().slice(0, 10);

    if (name === 'webUsers') {
      if (lowerBound) return isToday ? 3 : 0;
      return has('active', '==', true)
        ? 18
        : has('role', '==', 'user')
          ? 20
          : 0;
    }
    if (name === 'webResumes') {
      return lowerBound ? (isToday ? 4 : 0) : 31;
    }
    if (name === 'webTemplates') {
      return has('active', '==', true) ? 5 : 7;
    }
    if (name === 'webPayments') {
      if (lowerBound) return isToday ? 2 : 0;
      if (has('status', '==', 'success')) return 8;
      if (has('status', '==', 'failed')) return 1;
      if (has('status', '==', 'pending')) return 3;
      return 12;
    }
    if (name === 'users') return 10;
    if (name === 'documents') return 11;
    if (name === 'applications') return 12;
    if (name === 'bugReports') {
      if (filters.some((filter) => filter.operator === 'in')) return 13;
      return has('status', '==', 'resolved') ? 13 : 13;
    }
    if (name === 'releases') return 14;
    return 0;
  };

  const makeQuery = (name: string, filters: Filter[] = []): Query => {
    const query: Query = {
      where: jest.fn((field: string, operator: string, value: any) =>
        makeQuery(name, [...filters, { field, operator, value }]),
      ),
      count: jest.fn(() => ({
        get: jest.fn(async () => ({
          data: () => ({ count: countFor(name, filters) }),
        })),
      })),
      select: jest.fn((...fields: string[]) => {
        queryOperations.push({ operation: 'select', args: fields, name });
        return makeQuery(name, filters);
      }),
      limit: jest.fn((limit: number) => {
        queryOperations.push({ operation: 'limit', args: [limit], name });
        return makeQuery(name, filters);
      }),
      get: jest.fn(async () => {
        if (
          name === 'webPayments' &&
          filters.some((f) => f.field === 'status')
        ) {
          return {
            docs: revenuePayments.map((data) => ({ data: () => data })),
          };
        }
        return { docs: [] };
      }),
    };
    return query;
  };

  return {
    collectionNames,
    collectionGroupNames,
    queryOperations,
    collection: jest.fn((name: string) => {
      collectionNames.push(name);
      if (options.failMobileReads && name === 'users') {
        throw new Error('Firestore mobile collection unavailable');
      }
      return makeQuery(name);
    }),
    collectionGroup: jest.fn((name: string) => {
      collectionGroupNames.push(name);
      return makeQuery(name);
    }),
  };
};

const buildService = (configured = false, firestore = makeFirestore()) => {
  const firebaseService = {
    isConfigured: jest.fn(() => configured),
    getFirestore: jest.fn(() => firestore),
  };
  const service = new AdminDashboardService(firebaseService as any);

  return { service, firebaseService, firestore };
};

describe('AdminDashboardService', () => {
  it('returns Firestore web metrics and a 30-day series when mobile is not configured', async () => {
    const { service, firebaseService, firestore } = buildService(false);
    const today = new Date().toISOString().slice(0, 10);

    const result = await service.getDashboard();

    expect(result.web).toMatchObject({
      users: { total: 20, active: 18 },
      resumes: 31,
      templates: { total: 7, active: 5 },
      payments: { total: 12, success: 8, pending: 3, failed: 1 },
      revenue: [
        { currency: 'MWK', amount: 30000 },
        { currency: 'USD', amount: 10 },
      ],
      recentSignups: 3,
    });
    expect(result.mobileConfigured).toBe(false);
    expect(result.mobile).toBeNull();
    expect(result.series).toHaveLength(30);
    expect(result.series[29]).toMatchObject({
      date: today,
      webUsers: 3,
      resumes: 4,
      successfulPayments: 2,
      mobileUsers: null,
      mobileDocuments: null,
    });
    expect(firestore.collectionNames).toEqual(
      expect.arrayContaining([
        'webUsers',
        'webResumes',
        'webTemplates',
        'webPayments',
      ]),
    );
    expect(firestore.collectionNames).not.toContain('users');
    expect(firebaseService.getFirestore).toHaveBeenCalled();
  });

  it('adds existing Firestore mobile metrics and daily series when configured', async () => {
    const { service, firestore } = buildService(true);

    const result = await service.getDashboard();

    expect(result.mobileConfigured).toBe(true);
    expect(result.mobile).toEqual({
      users: 10,
      documents: 11,
      applications: 12,
      bugReports: { total: 13, open: 13, resolved: 13 },
      releases: 14,
    });
    expect(firestore.collectionNames).toContain('users');
    expect(firestore.collectionGroupNames).toEqual(
      expect.arrayContaining(['documents', 'applications']),
    );
  });

  it('preserves web metrics and returns null mobile series on mobile Firestore failures', async () => {
    const firestore = makeFirestore({ failMobileReads: true });
    const { service } = buildService(true, firestore);

    const result = await service.getDashboard();

    expect(result.web.users.total).toBe(20);
    expect(result.mobileConfigured).toBe(true);
    expect(result.mobile).toBeNull();
    expect(result.mobileError).toBe(
      'Mobile metrics are temporarily unavailable',
    );
    expect(
      result.series.every(
        (point: any) =>
          point.mobileUsers === null && point.mobileDocuments === null,
      ),
    ).toBe(true);
  });

  it('bounds revenue document reads and groups totals by currency without conversion', async () => {
    const { service, firestore } = buildService(false);

    const result = await service.getDashboard();

    expect(result.web.revenue).toEqual([
      { currency: 'MWK', amount: 30000 },
      { currency: 'USD', amount: 10 },
    ]);
    expect(firestore.queryOperations).toEqual(
      expect.arrayContaining([
        {
          operation: 'select',
          args: ['currency', 'amount'],
          name: 'webPayments',
        },
        { operation: 'limit', args: [10001], name: 'webPayments' },
      ]),
    );
    expect(result.web.revenueMayBeIncomplete).toBe(false);
  });

  it('marks revenue as potentially incomplete when more than 10,000 payments exist', async () => {
    const revenuePayments = Array.from({ length: 10001 }, () => ({
      currency: 'MWK',
      amount: 1,
    }));
    const { service } = buildService(false, makeFirestore({ revenuePayments }));

    const result = await service.getDashboard();

    expect(result.web.revenue).toEqual([{ currency: 'MWK', amount: 10000 }]);
    expect(result.web.revenueMayBeIncomplete).toBe(true);
  });
});
