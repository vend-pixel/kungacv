// THIRD PARTY IMPORTS
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FieldPath } from 'firebase-admin/firestore';
import { createHmac, timingSafeEqual } from 'crypto';
import { nanoid } from 'nanoid';

// INNER IMPORTS
import { FirebaseService } from 'src/modules/firebase/firebase.service';
import { PayChanguService, VerifyResult } from './paychangu.service';
import { InitiatePaymentDto } from '../dto';
import { AdminPaymentListQueryDto } from '../dto/admin-payment.dto';

const PAYMENT_COLLECTION = 'webPayments';
const PURCHASE_COLLECTION = 'webPurchases';
const USER_COLLECTION = 'webUsers';
const ADMIN_SCAN_LIMIT = 5000;
const DAY_MS = 24 * 60 * 60 * 1000;

type PaymentRecord = Record<string, any> & {
  tx_ref: string;
  user_uid: string;
  amount: number;
  currency: string;
  plan: string;
  status: 'pending' | 'success' | 'failed';
};

@Injectable()
export class PaymentService {
  private readonly logger = new Logger(PaymentService.name);

  constructor(
    private readonly firebaseService: FirebaseService,
    private readonly paychanguService: PayChanguService,
    private readonly configService: ConfigService,
  ) {}

  private get price(): number {
    return Number(this.configService.get('paychangu.pro_price_mwk')) || 5000;
  }

  private get passDays(): number {
    return Number(this.configService.get('paychangu.pro_pass_days')) || 30;
  }

  private get clientUrl(): string {
    return this.configService.get('client_url') || 'http://localhost:3001';
  }

  private get firestore() {
    return this.firebaseService.getFirestore();
  }

  private paymentRef(txRef: string) {
    if (typeof txRef !== 'string' || !txRef || txRef.includes('/')) {
      throw new NotFoundException('payment not found');
    }
    return this.firestore.collection(PAYMENT_COLLECTION).doc(txRef);
  }

  private async readPayment(txRef: string): Promise<PaymentRecord | null> {
    const snapshot = await this.paymentRef(txRef).get();
    return snapshot.exists
      ? ({ ...snapshot.data(), tx_ref: snapshot.id } as PaymentRecord)
      : null;
  }

  async getPlans() {
    return {
      plans: [
        {
          id: 'pro',
          name: 'KungaCV Pro',
          price: this.price,
          currency: 'MWK',
          days: this.passDays,
        },
      ],
    };
  }

  async initiate(user: any, dto: InitiatePaymentDto) {
    const plan = dto?.plan || 'pro';

    if (plan !== 'pro') {
      throw new BadRequestException('unknown plan');
    }

    if (!user?.uid || !user?.email) {
      throw new BadRequestException('user details required for payment');
    }

    const amount = this.price;
    const tx_ref = `kunga_${nanoid(14)}`;
    const firstName = String(user?.name || 'KungaCV')
      .trim()
      .split(/\s+/)[0];
    const lastName =
      String(user?.name || '')
        .trim()
        .split(/\s+/)
        .slice(1)
        .join(' ') || undefined;
    const paymentRef = this.paymentRef(tx_ref);
    const now = new Date();

    await paymentRef.create({
      tx_ref,
      user_uid: user.uid,
      user_email: user.email,
      plan,
      package_uid: null,
      provider: 'paychangu',
      amount,
      currency: 'MWK',
      status: 'pending',
      checkout_url: null,
      mode: null,
      charge_id: null,
      channel: null,
      paid_at: null,
      failed_at: null,
      failure_code: null,
      createdAt: now,
      updatedAt: now,
    });

    try {
      // Network calls must stay outside Firestore transactions: transaction
      // callbacks may be retried by Firestore.
      const data = await this.paychanguService.initiate({
        amount: String(amount),
        currency: 'MWK',
        email: user.email,
        first_name: firstName,
        ...(lastName ? { last_name: lastName } : {}),
        tx_ref,
        callback_url: `${this.clientUrl}/payment/result`,
        return_url: `${this.clientUrl}/payment/result?status=failed`,
        customization: {
          title: 'KungaCV Pro',
          description: `${this.passDays}-day Pro pass — watermark-free PDF exports`,
        },
      });

      await paymentRef.update({
        checkout_url: data?.checkout_url || null,
        mode: data?.data?.mode || null,
        updatedAt: new Date(),
      });

      return {
        tx_ref,
        checkout_url: data?.checkout_url,
        amount,
        currency: 'MWK',
        plan,
        days: this.passDays,
      };
    } catch (err) {
      await this.firestore
        .runTransaction(async (transaction) => {
          const snapshot = await transaction.get(paymentRef);
          if (snapshot.exists && snapshot.data()?.status === 'pending') {
            transaction.update(paymentRef, {
              status: 'failed',
              failed_at: new Date(),
              updatedAt: new Date(),
            });
          }
        })
        .catch((error) => {
          this.logger.error(
            JSON.stringify({
              event: 'payment_failure_update_failed',
              txRef: tx_ref,
            }),
            error instanceof Error ? error.stack : undefined,
          );
        });
      throw err;
    }
  }

  async checkStatus(txRef: string, requester: any) {
    const payment = await this.readPayment(txRef);

    if (!payment) {
      throw new NotFoundException('payment not found');
    }

    if (payment.user_uid !== requester?.uid && requester?.role !== 'admin') {
      throw new ForbiddenException();
    }

    const settled = await this.settle(txRef);

    return this.toJSON(settled);
  }

  // Webhook: HMAC-SHA256 over the untouched raw body, then ALWAYS re-query
  // via verify before granting (SECURITY.md / research-paychangu.md).
  async handleWebhook(rawBody: Buffer, signature: string) {
    const secret = this.configService.get('paychangu.webhook_secret');

    if (!secret) {
      throw new BadRequestException('webhook not configured');
    }

    if (!this.isValidSignature(rawBody, signature, secret)) {
      throw new BadRequestException('invalid signature');
    }

    let event: any;
    try {
      event = JSON.parse(rawBody.toString('utf8'));
    } catch {
      throw new BadRequestException('invalid payload');
    }

    const candidateTxRef =
      event?.tx_ref || event?.reference || event?.data?.tx_ref;
    const txRef =
      typeof candidateTxRef === 'string' &&
      candidateTxRef.length <= 100 &&
      /^kunga_[A-Za-z0-9_-]+$/.test(candidateTxRef)
        ? candidateTxRef
        : undefined;

    if (candidateTxRef && !txRef) {
      this.logger.warn('webhook ignored invalid transaction reference');
    }

    if (txRef) {
      const payment = await this.readPayment(txRef);

      if (payment && payment.status === 'pending') {
        await this.settle(txRef).catch((err) =>
          this.logger.error(
            JSON.stringify({ event: 'webhook_settlement_failed', txRef }),
            err instanceof Error ? err.stack : undefined,
          ),
        );
      } else if (!payment) {
        this.logger.warn(`webhook for unknown tx_ref ${txRef}`);
      }
    }

    return { received: true };
  }

  private isValidSignature(
    rawBody: Buffer,
    signature: string,
    secret: string,
  ): boolean {
    if (!rawBody || !signature) return false;

    const expected = createHmac('sha256', secret)
      .update(rawBody as any)
      .digest('hex');

    try {
      return timingSafeEqual(
        Buffer.from(expected.toLowerCase(), 'hex') as any,
        Buffer.from(String(signature).toLowerCase(), 'hex') as any,
      );
    } catch {
      return false;
    }
  }

  // Verify with the gateway before any terminal state transition or entitlement.
  private async settle(txRef: string): Promise<PaymentRecord> {
    const payment = await this.readPayment(txRef);

    if (!payment) {
      throw new NotFoundException('payment not found');
    }

    if (payment.status !== 'pending') {
      return payment;
    }

    const data: VerifyResult | null = await this.paychanguService.verify(txRef);

    if (!data) {
      return payment;
    }

    const status = String(data.status || '').toLowerCase();

    if (status === 'success') {
      const amount = Number(data.amount);
      const currency = String(data.currency || '').toUpperCase();

      if (amount !== payment.amount || currency !== 'MWK') {
        this.logger.error(
          `integrity check failed for ${txRef}: got ${amount} ${currency}, expected ${payment.amount} MWK`,
        );
        throw new BadRequestException('payment verification failed');
      }

      return this.complete(payment, data);
    }

    if (status === 'failed') {
      const paymentRef = this.paymentRef(txRef);
      return this.firestore.runTransaction(async (transaction) => {
        const snapshot = await transaction.get(paymentRef);
        if (!snapshot.exists) throw new NotFoundException('payment not found');
        const current = {
          ...snapshot.data(),
          tx_ref: snapshot.id,
        } as PaymentRecord;
        if (current.status === 'pending') {
          const now = new Date();
          transaction.update(paymentRef, {
            status: 'failed',
            failed_at: now,
            updatedAt: now,
          });
          return {
            ...current,
            status: 'failed',
            failed_at: now,
            updatedAt: now,
          };
        }
        return current;
      });
    }

    return payment;
  }

  private async complete(
    payment: PaymentRecord,
    data: VerifyResult,
  ): Promise<PaymentRecord> {
    const now = new Date();
    const proExpiresAt = new Date(now.getTime() + this.passDays * DAY_MS);
    const paymentRef = this.paymentRef(payment.tx_ref);
    const userRef = this.firestore
      .collection(USER_COLLECTION)
      .doc(payment.user_uid);
    const purchaseRef = this.firestore
      .collection(PURCHASE_COLLECTION)
      .doc(payment.tx_ref);

    return this.firestore
      .runTransaction(async (transaction) => {
        const snapshots = await Promise.all([
          transaction.get(paymentRef),
          transaction.get(userRef),
          transaction.get(purchaseRef),
        ]);
        const paymentSnapshot = snapshots[0];
        const userSnapshot = snapshots[1];
        const purchaseSnapshot = snapshots[2];

        if (!paymentSnapshot.exists)
          throw new NotFoundException('payment not found');
        if (!userSnapshot.exists) throw new NotFoundException('user not found');
        const current = {
          ...paymentSnapshot.data(),
          tx_ref: paymentSnapshot.id,
        } as PaymentRecord;

        if (current.status !== 'pending') return current;
        // Guard against a record being changed between verification and commit.
        if (
          current.amount !== payment.amount ||
          current.currency !== payment.currency
        ) {
          throw new BadRequestException('payment verification failed');
        }

        const updated: PaymentRecord = {
          ...current,
          status: 'success',
          mode: data.mode || current.mode || null,
          charge_id: data.charge_id || null,
          channel: data.authorization?.channel || data.channel || null,
          paid_at: now,
          updatedAt: now,
        };

        transaction.update(paymentRef, {
          status: 'success',
          mode: updated.mode,
          charge_id: updated.charge_id,
          channel: updated.channel,
          paid_at: now,
          updatedAt: now,
        });

        // Merge is intentional: webUsers may contain profile fields owned by the
        // separate user domain; payment only mutates its Pro entitlement fields.
        transaction.set(
          userRef,
          { isPro: true, proExpiresAt, plan: current.plan },
          { merge: true },
        );

        if (!purchaseSnapshot.exists) {
          transaction.create(purchaseRef, {
            uid: payment.tx_ref,
            user_uid: current.user_uid,
            purchase_type: 'individual_transaction',
            purchase_uid: payment.tx_ref,
            price: current.amount,
            purchased_date: now,
            purchase_valid_till: proExpiresAt,
            purchase_valid_days: this.passDays,
            purchase_valid_forever: false,
            active: true,
            createdAt: now,
            updatedAt: now,
          });
        }

        return updated;
      })
      .then((settled) => {
        if (settled.status === 'success') {
          this.logger.log(
            `Pro granted to ${settled.user_uid} until ${proExpiresAt.toISOString()} (${settled.tx_ref})`,
          );
        }
        return settled;
      });
  }

  private toJSON(payment: PaymentRecord) {
    return {
      tx_ref: payment.tx_ref,
      status: payment.status,
      amount: payment.amount,
      currency: payment.currency,
      plan: payment.plan,
      paid_at: this.asDate(payment.paid_at),
    };
  }

  async listAdmin(query: AdminPaymentListQueryDto) {
    if (query.from && query.to && new Date(query.from) > new Date(query.to)) {
      throw new BadRequestException('from date must be before date to');
    }

    const snapshot = await this.firestore
      .collection(PAYMENT_COLLECTION)
      .orderBy(FieldPath.documentId())
      .limit(ADMIN_SCAN_LIMIT + 1)
      .get();
    const truncated = snapshot.docs.length > ADMIN_SCAN_LIMIT;
    const scanned = snapshot.docs.slice(0, ADMIN_SCAN_LIMIT).map((doc) => ({
      ...doc.data(),
      tx_ref: doc.id,
    })) as PaymentRecord[];

    const from = query.from ? new Date(query.from).getTime() : undefined;
    const to = query.to ? new Date(query.to).getTime() : undefined;
    const filtered = scanned.filter((payment) => {
      if (query.status && payment.status !== query.status) return false;
      if (query.plan && payment.plan !== query.plan) return false;
      if (query.userUid && payment.user_uid !== query.userUid) return false;
      if (query.txRef && payment.tx_ref !== query.txRef) return false;
      const createdAt = this.asDate(payment.createdAt)?.getTime();
      if (from !== undefined && (createdAt === undefined || createdAt < from)) {
        return false;
      }
      if (to !== undefined && (createdAt === undefined || createdAt > to)) {
        return false;
      }
      return true;
    });

    const sortFields = new Set(['createdAt', 'paid_at', 'amount', 'status']);
    const sortField = sortFields.has(query.sort) ? query.sort : 'createdAt';
    const direction = query.order === 'asc' ? 1 : -1;
    filtered.sort((a, b) => {
      const compared = this.compareValues(a[sortField], b[sortField]);
      return compared === 0
        ? direction * String(a.tx_ref).localeCompare(String(b.tx_ref))
        : direction * compared;
    });

    const skip = (query.page - 1) * query.perPage;
    return {
      payments: filtered
        .slice(skip, skip + query.perPage)
        .map((payment) => this.toAdminJSON(payment)),
      count: filtered.length,
      page: query.page,
      perPage: query.perPage,
      truncated,
      countIsPartial: truncated,
      scanLimit: ADMIN_SCAN_LIMIT,
    };
  }

  async findAdmin(txRef: string) {
    const payment = await this.readPayment(txRef);
    if (!payment) throw new NotFoundException('payment not found');
    return this.toAdminJSON(payment);
  }

  private toAdminJSON(payment: PaymentRecord) {
    return {
      id: payment.tx_ref,
      tx_ref: payment.tx_ref,
      user_uid: payment.user_uid,
      user_email: payment.user_email,
      plan: payment.plan,
      package_uid: payment.package_uid,
      provider: payment.provider,
      amount: payment.amount,
      currency: payment.currency,
      status: payment.status,
      mode: payment.mode,
      charge_id: payment.charge_id,
      channel: payment.channel,
      paid_at: this.asDate(payment.paid_at),
      failed_at: this.asDate(payment.failed_at),
      failure_code: payment.failure_code,
      createdAt: this.asDate(payment.createdAt),
      updatedAt: this.asDate(payment.updatedAt),
    };
  }

  private asDate(value: any): Date | undefined {
    if (value === null || value === undefined) return undefined;
    if (value instanceof Date) return value;
    if (typeof value?.toDate === 'function') return value.toDate();
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? undefined : date;
  }

  private compareValues(a: any, b: any): number {
    const left =
      a instanceof Date || typeof a?.toDate === 'function'
        ? this.asDate(a)?.getTime()
        : a;
    const right =
      b instanceof Date || typeof b?.toDate === 'function'
        ? this.asDate(b)?.getTime()
        : b;
    if (left === right) return 0;
    if (left === undefined || left === null) return -1;
    if (right === undefined || right === null) return 1;
    if (typeof left === 'number' && typeof right === 'number') {
      return left - right;
    }
    return String(left).localeCompare(String(right));
  }
}
