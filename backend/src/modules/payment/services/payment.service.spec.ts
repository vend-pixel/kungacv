// THIRD PARTY IMPORTS
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { createHmac } from 'crypto';

// INNER IMPORTS
import { PaymentService } from './payment.service';

type StoredDoc = Record<string, any>;

const createFirestoreMock = () => {
  const collections = new Map<string, Map<string, StoredDoc>>();
  const docsFor = (name: string) => {
    let documents = collections.get(name);
    if (!documents) {
      documents = new Map();
      collections.set(name, documents);
    }
    return documents;
  };
  const makeRef = (collectionName: string, id: string) => ({
    id,
    get: async () => {
      const data = docsFor(collectionName).get(id);
      return {
        id,
        exists: Boolean(data),
        data: () => data && { ...data },
      };
    },
    create: async (data: StoredDoc) => {
      if (docsFor(collectionName).has(id)) throw new Error('already exists');
      docsFor(collectionName).set(id, { ...data });
    },
    update: async (data: StoredDoc) => {
      const current = docsFor(collectionName).get(id);
      if (!current) throw new Error('missing document');
      docsFor(collectionName).set(id, { ...current, ...data });
    },
  });
  const firestore: any = {
    collection: (name: string) => ({
      doc: (id: string) => makeRef(name, id),
      orderBy: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      get: async () => ({
        docs: [...docsFor(name).entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([id, data]) => ({ id, data: () => ({ ...data }) })),
      }),
    }),
    runTransaction: async (callback: (transaction: any) => Promise<any>) =>
      callback({
        get: async (ref: any) => ref.get(),
        update: (ref: any, data: StoredDoc) => {
          const current = docsFor(ref.collectionName || '').get(ref.id);
          return ref.update(data, current);
        },
        set: (ref: any, data: StoredDoc, options?: { merge?: boolean }) => {
          const collectionName = ref.collectionName;
          if (!collectionName) throw new Error('mock ref missing collection');
          const current = docsFor(collectionName).get(ref.id);
          docsFor(collectionName).set(
            ref.id,
            options?.merge && current ? { ...current, ...data } : { ...data },
          );
        },
        create: (ref: any, data: StoredDoc) => {
          const collectionName = ref.collectionName;
          if (!collectionName) throw new Error('mock ref missing collection');
          if (docsFor(collectionName).has(ref.id))
            throw new Error('already exists');
          docsFor(collectionName).set(ref.id, { ...data });
        },
      }),
  };

  // Attach collection names to references for transaction writes.
  const originalCollection = firestore.collection;
  firestore.collection = (name: string) => {
    const collection = originalCollection(name);
    const originalDoc = collection.doc;
    collection.doc = (id: string) => ({
      ...originalDoc(id),
      collectionName: name,
    });
    return collection;
  };

  return { firestore, docsFor };
};

describe('PaymentService', () => {
  const paychanguService = {
    initiate: jest.fn(),
    verify: jest.fn(),
  };
  const WEBHOOK_SECRET = 'whsec_test123';
  const makeConfig = (overrides: Record<string, any> = {}) => ({
    get: jest.fn((key: string) =>
      key in overrides
        ? overrides[key]
        : key === 'paychangu.webhook_secret'
          ? WEBHOOK_SECRET
          : undefined,
    ),
  });

  let service: PaymentService;
  let firestore: any;
  let docsFor: (name: string) => Map<string, StoredDoc>;

  beforeEach(() => {
    jest.clearAllMocks();
    const mock = createFirestoreMock();
    firestore = mock.firestore;
    docsFor = mock.docsFor;
    const firebaseService = { getFirestore: jest.fn(() => firestore) };
    service = new PaymentService(
      firebaseService as any,
      paychanguService as any,
      makeConfig() as any,
    );
  });

  const sign = (rawBody: Buffer, secret = WEBHOOK_SECRET) =>
    createHmac('sha256', secret)
      .update(rawBody as any)
      .digest('hex');

  const pendingPayment = (overrides: StoredDoc = {}) => ({
    tx_ref: 'kunga_1',
    user_uid: 'user_1',
    user_email: 'user@example.com',
    plan: 'pro',
    amount: 5000,
    currency: 'MWK',
    status: 'pending',
    checkout_url: 'https://provider.example/private',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  });

  describe('getPlans', () => {
    it('uses the configured price and pass days', async () => {
      const firebaseService = { getFirestore: jest.fn(() => firestore) };
      service = new PaymentService(
        firebaseService as any,
        paychanguService as any,
        makeConfig({
          'paychangu.pro_price_mwk': '7500',
          'paychangu.pro_pass_days': '60',
        }) as any,
      );
      await expect(service.getPlans()).resolves.toEqual({
        plans: [
          {
            id: 'pro',
            name: 'KungaCV Pro',
            price: 7500,
            currency: 'MWK',
            days: 60,
          },
        ],
      });
    });
  });

  describe('initiate', () => {
    it('rejects unknown plan ids without creating a Firestore payment', async () => {
      await expect(
        service.initiate({ uid: 'u1', email: 'a@b.com' }, {
          plan: 'lifetime',
        } as any),
      ).rejects.toThrow(BadRequestException);
      expect(docsFor('webPayments').size).toBe(0);
    });

    it('stores the payment and starts checkout outside a transaction', async () => {
      paychanguService.initiate.mockResolvedValue({
        checkout_url: 'https://provider.example/session',
        data: { mode: 'test' },
      });
      const result = await service.initiate(
        { uid: 'user_1', email: 'user@example.com', name: 'Test User' },
        {} as any,
      );

      expect(result).toMatchObject({
        amount: 5000,
        currency: 'MWK',
        plan: 'pro',
      });
      expect(paychanguService.initiate).toHaveBeenCalledWith(
        expect.objectContaining({ tx_ref: result.tx_ref, first_name: 'Test' }),
      );
      expect(docsFor('webPayments').get(result.tx_ref)).toMatchObject({
        status: 'pending',
        checkout_url: 'https://provider.example/session',
      });
    });
  });

  describe('checkStatus', () => {
    it('404s for an unknown tx_ref', async () => {
      await expect(
        service.checkStatus('kunga_missing', { uid: 'user_1' }),
      ).rejects.toThrow(NotFoundException);
    });

    it('403s when a different user asks about the payment', async () => {
      docsFor('webPayments').set(
        'kunga_1',
        pendingPayment({ user_uid: 'someone-else' }),
      );
      await expect(
        service.checkStatus('kunga_1', { uid: 'user_1', role: 'user' }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('allows an admin to check a payment and does not reverify terminal state', async () => {
      docsFor('webPayments').set(
        'kunga_1',
        pendingPayment({ status: 'failed' }),
      );
      const result = await service.checkStatus('kunga_1', {
        uid: 'admin_1',
        role: 'admin',
      });
      expect(result).toMatchObject({ tx_ref: 'kunga_1', status: 'failed' });
      expect(paychanguService.verify).not.toHaveBeenCalled();
    });
  });

  describe('signature validation and webhooks', () => {
    const body = Buffer.from(
      JSON.stringify({ tx_ref: 'kunga_1', status: 'success' }),
    );

    it('accepts the correct HMAC and rejects altered bodies', () => {
      expect(
        (service as any).isValidSignature(body, sign(body), WEBHOOK_SECRET),
      ).toBe(true);
      expect(
        (service as any).isValidSignature(
          Buffer.from('changed'),
          sign(body),
          WEBHOOK_SECRET,
        ),
      ).toBe(false);
    });

    it('rejects invalid signatures before looking up a payment', async () => {
      await expect(service.handleWebhook(body, 'deadbeef')).rejects.toThrow(
        'invalid signature',
      );
      expect(paychanguService.verify).not.toHaveBeenCalled();
    });

    it('rejects when the webhook secret is absent', async () => {
      service = new PaymentService(
        { getFirestore: jest.fn(() => firestore) } as any,
        paychanguService as any,
        makeConfig({ 'paychangu.webhook_secret': undefined }) as any,
      );
      await expect(service.handleWebhook(body, sign(body))).rejects.toThrow(
        'webhook not configured',
      );
    });

    it('acknowledges an unknown transaction without granting anything', async () => {
      await expect(service.handleWebhook(body, sign(body))).resolves.toEqual({
        received: true,
      });
      expect(paychanguService.verify).not.toHaveBeenCalled();
      expect(docsFor('webUsers').size).toBe(0);
    });

    it('always verifies with PayChangu before atomically granting Pro and recording a purchase', async () => {
      docsFor('webPayments').set('kunga_1', pendingPayment());
      docsFor('webUsers').set('user_1', {
        uid: 'user_1',
        name: 'Existing User',
      });
      paychanguService.verify.mockResolvedValue({
        status: 'success',
        amount: '5000',
        currency: 'mwk',
        mode: 'test',
        charge_id: 'charge_123',
        authorization: { channel: 'mobile_money' },
      });

      const result = await service.checkStatus('kunga_1', { uid: 'user_1' });

      expect(paychanguService.verify).toHaveBeenCalledWith('kunga_1');
      expect(result).toMatchObject({ tx_ref: 'kunga_1', status: 'success' });
      expect(docsFor('webPayments').get('kunga_1')).toMatchObject({
        status: 'success',
        charge_id: 'charge_123',
        channel: 'mobile_money',
      });
      expect(docsFor('webUsers').get('user_1')).toMatchObject({
        name: 'Existing User',
        isPro: true,
        plan: 'pro',
      });
      expect(docsFor('webPurchases').get('kunga_1')).toMatchObject({
        uid: 'kunga_1',
        purchase_uid: 'kunga_1',
        purchase_type: 'individual_transaction',
        active: true,
      });
    });

    it('does not settle or create a partial user when the paying account is missing', async () => {
      docsFor('webPayments').set('kunga_1', pendingPayment());
      paychanguService.verify.mockResolvedValue({
        status: 'success',
        amount: 5000,
        currency: 'MWK',
      });

      await expect(
        service.checkStatus('kunga_1', { uid: 'user_1' }),
      ).rejects.toThrow(NotFoundException);

      expect(docsFor('webPayments').get('kunga_1')?.status).toBe('pending');
      expect(docsFor('webUsers').size).toBe(0);
      expect(docsFor('webPurchases').size).toBe(0);
    });

    it('does not transition or grant Pro when verified amount or currency is wrong', async () => {
      docsFor('webPayments').set('kunga_1', pendingPayment());
      paychanguService.verify.mockResolvedValue({
        status: 'success',
        amount: 1,
        currency: 'USD',
      });

      await expect(
        service.checkStatus('kunga_1', { uid: 'user_1' }),
      ).rejects.toThrow(BadRequestException);
      expect(docsFor('webPayments').get('kunga_1')?.status).toBe('pending');
      expect(docsFor('webUsers').size).toBe(0);
      expect(docsFor('webPurchases').size).toBe(0);
    });

    it('does not duplicate the entitlement or reconciliation record after settlement', async () => {
      docsFor('webPayments').set('kunga_1', pendingPayment());
      docsFor('webUsers').set('user_1', { uid: 'user_1' });
      paychanguService.verify.mockResolvedValue({
        status: 'success',
        amount: 5000,
        currency: 'MWK',
      });
      await service.checkStatus('kunga_1', { uid: 'user_1' });
      const firstPurchase = docsFor('webPurchases').get('kunga_1');
      await service.checkStatus('kunga_1', { uid: 'user_1' });

      expect(paychanguService.verify).toHaveBeenCalledTimes(1);
      expect(docsFor('webPurchases').size).toBe(1);
      expect(docsFor('webPurchases').get('kunga_1')).toEqual(firstPurchase);
    });
  });
});
