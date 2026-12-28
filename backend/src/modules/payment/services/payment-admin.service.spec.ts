import { BadRequestException } from '@nestjs/common';
import { PaymentService } from './payment.service';

describe('PaymentService admin queries', () => {
  const docs: Array<{ id: string; data: () => Record<string, any> }> = [];
  const query = {
    orderBy: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    get: jest.fn(async () => ({ docs })),
  };
  const firestore = { collection: jest.fn(() => query) };
  let service: PaymentService;

  beforeEach(() => {
    jest.clearAllMocks();
    docs.splice(0, docs.length);
    query.get.mockResolvedValue({ docs });
    service = new PaymentService(
      { getFirestore: jest.fn(() => firestore) } as any,
      {} as any,
      { get: jest.fn() } as any,
    );
  });

  it('uses allowlisted filters, paginates, and omits private gateway fields', async () => {
    docs.push({
      id: 'kunga_1',
      data: () => ({
        user_uid: 'user_1',
        user_email: 'user@example.com',
        plan: 'pro',
        amount: 5000,
        currency: 'MWK',
        status: 'success',
        checkout_url: 'https://provider.example/private-session',
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
      }),
    });
    const result = await service.listAdmin({
      page: 1,
      perPage: 25,
      status: 'success',
      userUid: 'user_1',
      sort: 'createdAt',
      order: 'desc',
      ignoredMongoOperator: { $where: 'true' },
    } as any);

    expect(firestore.collection).toHaveBeenCalledWith('webPayments');
    expect(query.orderBy).toHaveBeenCalledTimes(1);
    expect(query.limit).toHaveBeenCalledWith(5001);
    expect(result.payments[0]).toEqual(
      expect.objectContaining({ tx_ref: 'kunga_1', user_uid: 'user_1' }),
    );
    expect(result.payments[0]).not.toHaveProperty('checkout_url');
    expect(result).toMatchObject({
      count: 1,
      truncated: false,
      countIsPartial: false,
    });
  });

  it('marks bounded results and counts as partial after the scan cap', async () => {
    for (let index = 0; index < 5001; index += 1) {
      docs.push({
        id: `kunga_${index}`,
        data: () => ({ status: 'pending', createdAt: new Date(index) }),
      });
    }

    const result = await service.listAdmin({
      page: 1,
      perPage: 25,
      sort: 'createdAt',
      order: 'desc',
    } as any);

    expect(result.truncated).toBe(true);
    expect(result.countIsPartial).toBe(true);
    expect(result.scanLimit).toBe(5000);
  });

  it('rejects an inverted date range', async () => {
    await expect(
      service.listAdmin({
        page: 1,
        perPage: 25,
        from: '2026-02-01T00:00:00.000Z',
        to: '2026-01-01T00:00:00.000Z',
      } as any),
    ).rejects.toThrow(BadRequestException);
  });
});
