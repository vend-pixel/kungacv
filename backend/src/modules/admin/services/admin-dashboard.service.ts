import { Injectable } from '@nestjs/common';
import { Timestamp } from 'firebase-admin/firestore';
import { FirebaseService } from 'src/modules/firebase/firebase.service';

const MAX_REVENUE_PAYMENT_ROWS = 10000;

type RevenueAggregate = { _id: string; amount: number };
type RevenueSummary = {
  byCurrency: RevenueAggregate[];
  mayBeIncomplete: boolean;
};

@Injectable()
export class AdminDashboardService {
  constructor(private readonly firebaseService: FirebaseService) {}

  async getDashboard() {
    const now = new Date();
    const end = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1),
    );
    const start = new Date(end);
    start.setUTCDate(start.getUTCDate() - 30);

    const firestore = this.firebaseService.getFirestore();
    const webUsers = firestore.collection('webUsers');
    const webResumes = firestore.collection('webResumes');
    const webTemplates = firestore.collection('webTemplates');
    const webPayments = firestore.collection('webPayments');

    const [
      totalUsers,
      activeUsers,
      resumeCount,
      templateCount,
      activeTemplateCount,
      paymentCount,
      successfulPaymentCount,
      failedPaymentCount,
      pendingPaymentCount,
      revenueByCurrency,
      userDaily,
      resumeDaily,
      paymentDaily,
    ] = await Promise.all([
      this.count(webUsers.where('role', '==', 'user')),
      this.count(
        webUsers.where('role', '==', 'user').where('active', '==', true),
      ),
      this.count(webResumes),
      this.count(webTemplates),
      this.count(
        webTemplates.where('active', '==', true).where('published', '==', true),
      ),
      this.count(webPayments),
      this.count(webPayments.where('status', '==', 'success')),
      this.count(webPayments.where('status', '==', 'failed')),
      this.count(webPayments.where('status', '==', 'pending')),
      this.aggregateRevenue(webPayments),
      this.aggregateDaily(webUsers, start, end, [['role', '==', 'user']]),
      this.aggregateDaily(webResumes, start, end),
      this.aggregateDaily(webPayments, start, end, [
        ['status', '==', 'success'],
      ]),
    ]);

    const mobileConfigured = this.firebaseService.isConfigured();
    let mobile: Record<string, any> | null = null;
    let mobileError: string | undefined;
    let mobileDailyUsers: Map<string, number> | null = null;
    let mobileDailyDocuments: Map<string, number> | null = null;

    if (mobileConfigured) {
      try {
        mobile = await this.getMobileMetrics();
        const daily = await this.getMobileDailySeries(start, end);
        mobileDailyUsers = daily.users;
        mobileDailyDocuments = daily.documents;
      } catch {
        mobile = null;
        mobileError = 'Mobile metrics are temporarily unavailable';
      }
    }

    const series = this.makeDateRange(start, end).map((date) => ({
      date,
      webUsers: userDaily.get(date) || 0,
      resumes: resumeDaily.get(date) || 0,
      successfulPayments: paymentDaily.get(date) || 0,
      mobileUsers: mobileDailyUsers ? mobileDailyUsers.get(date) || 0 : null,
      mobileDocuments: mobileDailyDocuments
        ? mobileDailyDocuments.get(date) || 0
        : null,
    }));

    return {
      web: {
        users: {
          total: totalUsers,
          active: activeUsers,
        },
        resumes: resumeCount,
        templates: {
          total: templateCount,
          active: activeTemplateCount,
        },
        payments: {
          total: paymentCount,
          success: successfulPaymentCount,
          failed: failedPaymentCount,
          pending: pendingPaymentCount,
        },
        revenue: revenueByCurrency.byCurrency.map((item) => ({
          currency: item._id,
          amount: item.amount,
        })),
        revenueMayBeIncomplete: revenueByCurrency.mayBeIncomplete,
        recentSignups: Array.from(userDaily.values()).reduce(
          (total, count) => total + count,
          0,
        ),
      },
      mobile,
      ...(mobileError ? { mobileError } : {}),
      mobileConfigured,
      series,
      generatedAt: new Date().toISOString(),
    };
  }

  private async count(query: any): Promise<number> {
    const snapshot = await query.count().get();
    return Number(snapshot.data()?.count || 0);
  }

  private async aggregateRevenue(payments: any): Promise<RevenueSummary> {
    const snapshot = await payments
      .where('status', '==', 'success')
      .select('currency', 'amount')
      .limit(MAX_REVENUE_PAYMENT_ROWS + 1)
      .get();
    const mayBeIncomplete = snapshot.docs.length > MAX_REVENUE_PAYMENT_ROWS;
    const totals = new Map<string, number>();

    snapshot.docs
      .slice(0, MAX_REVENUE_PAYMENT_ROWS)
      .forEach((document: any) => {
        const data = document.data() || {};
        const currency =
          typeof data.currency === 'string' && data.currency.trim()
            ? data.currency
            : 'UNKNOWN';
        const amount = Number(data.amount || 0);
        totals.set(
          currency,
          (totals.get(currency) || 0) + (Number.isFinite(amount) ? amount : 0),
        );
      });

    return {
      byCurrency: Array.from(totals, ([_id, amount]) => ({ _id, amount })).sort(
        (left, right) => left._id.localeCompare(right._id),
      ),
      mayBeIncomplete,
    };
  }

  private async aggregateDaily(
    collection: any,
    start: Date,
    end: Date,
    filters: Array<[string, FirebaseFirestore.WhereFilterOp, unknown]> = [],
  ): Promise<Map<string, number>> {
    const dates = this.makeDateRange(start, end);
    const dailyCounts = await Promise.all(
      dates.map(async (date) => {
        const dayStart = new Date(`${date}T00:00:00.000Z`);
        const dayEnd = new Date(dayStart);
        dayEnd.setUTCDate(dayEnd.getUTCDate() + 1);
        let query = collection;
        filters.forEach(([field, operator, value]) => {
          query = query.where(field, operator, value);
        });
        query = query
          .where('createdAt', '>=', Timestamp.fromDate(dayStart))
          .where('createdAt', '<', Timestamp.fromDate(dayEnd));
        return [date, await this.count(query)] as const;
      }),
    );

    return new Map(dailyCounts);
  }

  private async getMobileMetrics() {
    const firestore = this.firebaseService.getFirestore();
    const [
      users,
      documents,
      applications,
      bugReports,
      openBugReports,
      resolvedBugReports,
      releases,
    ] = await Promise.all([
      firestore.collection('users').count().get(),
      firestore.collectionGroup('documents').count().get(),
      firestore.collectionGroup('applications').count().get(),
      firestore.collection('bugReports').count().get(),
      firestore
        .collection('bugReports')
        .where('status', 'in', ['submitted', 'triaged'])
        .count()
        .get(),
      firestore
        .collection('bugReports')
        .where('status', '==', 'resolved')
        .count()
        .get(),
      firestore.collection('releases').count().get(),
    ]);

    return {
      users: users.data().count,
      documents: documents.data().count,
      applications: applications.data().count,
      bugReports: {
        total: bugReports.data().count,
        open: openBugReports.data().count,
        resolved: resolvedBugReports.data().count,
      },
      releases: releases.data().count,
    };
  }

  private async getMobileDailySeries(start: Date, end: Date) {
    const firestore = this.firebaseService.getFirestore();
    const lowerBound = Timestamp.fromDate(start);
    const upperBound = Timestamp.fromDate(end);
    const [users, documents] = await Promise.all([
      firestore
        .collection('users')
        .where('createdAt', '>=', lowerBound)
        .where('createdAt', '<', upperBound)
        .limit(10000)
        .get(),
      firestore
        .collectionGroup('documents')
        .where('createdAt', '>=', lowerBound)
        .where('createdAt', '<', upperBound)
        .limit(10000)
        .get(),
    ]);

    return {
      users: this.countSnapshotsByDate(users.docs),
      documents: this.countSnapshotsByDate(documents.docs),
    };
  }

  private countSnapshotsByDate(snapshots: any[]): Map<string, number> {
    const counts = new Map<string, number>();
    snapshots.forEach((snapshot) => {
      const value = snapshot.data()?.createdAt;
      let date: Date | null = null;
      if (value && typeof value.toDate === 'function') {
        date = value.toDate();
      } else if (value instanceof Date) {
        date = value;
      }
      if (!date || Number.isNaN(date.getTime())) return;
      const key = this.formatDate(date);
      counts.set(key, (counts.get(key) || 0) + 1);
    });
    return counts;
  }

  private makeDateRange(start: Date, end: Date): string[] {
    const dates: string[] = [];
    for (
      const date = new Date(start);
      date < end;
      date.setUTCDate(date.getUTCDate() + 1)
    ) {
      dates.push(this.formatDate(date));
    }
    return dates;
  }

  private formatDate(date: Date): string {
    return date.toISOString().slice(0, 10);
  }
}
