import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { nanoid } from 'nanoid';
import { FirebaseService } from 'src/modules/firebase/firebase.service';
import {
  CloudinaryService,
  PreviewUpload,
} from 'src/modules/media/cloudinary.service';
import {
  CreateTemplateDto,
  TemplateListQueryDto,
  UpdateTemplateDto,
} from '../dto/template.dto';
import { TemplateAccess } from '../template.constants';

const COLLECTION = 'webTemplates';
const SLUG_INDEX = 'webTemplateSlugIndex';
const SUBSCRIPTION_COLLECTION = 'webSubscriptions';
const SCAN_LIMIT = 5000;
const SORT_FIELDS = new Set(['sortOrder', 'name', 'createdAt', 'updatedAt']);

@Injectable()
export class TemplateService {
  constructor(
    private readonly firebaseService: FirebaseService,
    private readonly cloudinaryService: CloudinaryService,
  ) {}

  async create(payload: CreateTemplateDto, actorUid: string) {
    const slug = this.normalizeSlug(payload.slug || payload.name);
    const packageUids = this.uniqueStrings(payload.packageUids);
    await this.assertPackagesExist(packageUids, false);
    const uid = `tpl_${nanoid(14)}`;
    const now = new Date();
    const data = {
      ...payload,
      uid,
      slug,
      packageUids,
      access: payload.access || TemplateAccess.FREE,
      version: payload.version || 1,
      sortOrder: payload.sortOrder ?? 0,
      published: false,
      active: true,
      createdBy: actorUid,
      updatedBy: actorUid,
      deletedAt: null,
      deletedBy: null,
      previewUrl: null,
      previewPublicId: null,
      createdAt: now,
      updatedAt: now,
    };
    const firestore = this.firebaseService.getFirestore();
    const templateRef = firestore.collection(COLLECTION).doc(uid);
    const slugRef = firestore.collection(SLUG_INDEX).doc(slug);
    await firestore.runTransaction(async (transaction) => {
      const existing = await transaction.get(slugRef);
      if (existing.exists)
        throw new ConflictException('template slug already exists');
      transaction.create(slugRef, { uid });
      transaction.create(templateRef, data);
    });
    return data;
  }

  async listPublic(query: TemplateListQueryDto) {
    return this.list(query, { active: true, published: true, deletedAt: null });
  }

  async listAdmin(query: TemplateListQueryDto) {
    const filter: Record<string, unknown> = {};
    if (!query.includeDeleted) filter.deletedAt = null;
    if (query.active !== undefined) filter.active = query.active;
    if (query.published !== undefined) filter.published = query.published;
    if (query.access) filter.access = query.access;
    if (query.packageUid) filter.packageUid = query.packageUid;
    return this.list(query, filter);
  }

  async findPublicByUid(uid: string) {
    const template = await this.getByUid(uid);
    if (
      !template ||
      !template.active ||
      !template.published ||
      template.deletedAt != null
    ) {
      throw new NotFoundException('template not found');
    }
    return this.serialize(template);
  }

  async findPublicBySlug(slug: string) {
    return this.findPublicByUidOrSlug(this.normalizeSlug(slug));
  }

  async findAdmin(uid: string) {
    const template = await this.getByUid(uid);
    if (!template) throw new NotFoundException('template not found');
    return this.serialize(template);
  }

  async update(uid: string, payload: UpdateTemplateDto, actorUid: string) {
    const firestore = this.firebaseService.getFirestore();
    const templateRef = firestore.collection(COLLECTION).doc(uid);
    const currentSnapshot = await templateRef.get();
    if (!currentSnapshot.exists)
      throw new NotFoundException('template not found');
    const current = currentSnapshot.data();
    const nextSlug = payload.slug
      ? this.normalizeSlug(payload.slug)
      : current.slug;
    if (current.published && payload.slug && nextSlug !== current.slug) {
      throw new BadRequestException('published template slugs cannot change');
    }
    const packageUids = payload.packageUids
      ? this.uniqueStrings(payload.packageUids)
      : current.packageUids || [];
    await this.assertPackagesExist(packageUids, false);

    const now = new Date();
    let result: Record<string, any> | undefined;
    await firestore.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(templateRef);
      if (!snapshot.exists) throw new NotFoundException('template not found');
      const latest = snapshot.data();
      if (latest.published && payload.slug && nextSlug !== latest.slug) {
        throw new BadRequestException('published template slugs cannot change');
      }
      if (nextSlug !== latest.slug) {
        const nextSlugRef = firestore.collection(SLUG_INDEX).doc(nextSlug);
        const existing = await transaction.get(nextSlugRef);
        if (existing.exists && existing.data()?.uid !== uid) {
          throw new ConflictException('template slug already exists');
        }
        transaction.set(nextSlugRef, { uid });
        if (latest.slug)
          transaction.delete(firestore.collection(SLUG_INDEX).doc(latest.slug));
      }
      result = {
        ...latest,
        ...payload,
        slug: nextSlug,
        packageUids,
        updatedBy: actorUid,
        updatedAt: now,
      };
      transaction.set(templateRef, result);
    });
    return this.serialize(result);
  }

  async publish(uid: string, actorUid: string) {
    const template = await this.getByUid(uid);
    if (!template) throw new NotFoundException('template not found');
    if (!template.config)
      throw new BadRequestException('template configuration is required');
    if (!template.previewUrl)
      throw new BadRequestException(
        'template preview is required before publishing',
      );
    if (template.access === TemplateAccess.PAID)
      await this.assertPackagesExist(template.packageUids || [], true);
    return this.updateLifecycle(uid, {
      published: true,
      active: true,
      updatedBy: actorUid,
      deletedAt: null,
      deletedBy: null,
    });
  }

  async disable(uid: string, actorUid: string) {
    return this.updateLifecycle(uid, { active: false, updatedBy: actorUid });
  }

  async restore(uid: string, actorUid: string) {
    return this.updateLifecycle(uid, {
      active: true,
      deletedAt: null,
      deletedBy: null,
      updatedBy: actorUid,
    });
  }

  async softDelete(uid: string, actorUid: string) {
    return this.updateLifecycle(uid, {
      active: false,
      published: false,
      deletedAt: new Date(),
      deletedBy: actorUid,
      updatedBy: actorUid,
    });
  }

  async uploadPreview(uid: string, file: PreviewUpload) {
    const ref = this.firebaseService
      .getFirestore()
      .collection(COLLECTION)
      .doc(uid);
    const snapshot = await ref.get();
    if (!snapshot.exists) throw new NotFoundException('template not found');
    const template = snapshot.data();
    const previousPublicId = template.previewPublicId;
    const uploaded = await this.cloudinaryService.uploadPreview(
      file,
      template.uid,
      template.version,
    );
    try {
      const saved = {
        ...template,
        previewUrl: uploaded.secureUrl,
        previewPublicId: uploaded.publicId,
        updatedAt: new Date(),
      };
      await ref.set(saved);
      if (previousPublicId && previousPublicId !== uploaded.publicId) {
        await this.cloudinaryService.deletePreview(previousPublicId);
      }
      return this.serialize(saved);
    } catch (error) {
      await this.cloudinaryService
        .deletePreview(uploaded.publicId)
        .catch(() => undefined);
      throw error;
    }
  }

  private async findPublicByUidOrSlug(value: string) {
    const byUid = await this.getByUid(value);
    if (byUid && byUid.active && byUid.published && byUid.deletedAt == null) {
      return this.serialize(byUid);
    }
    const slugSnapshot = await this.firebaseService
      .getFirestore()
      .collection(SLUG_INDEX)
      .doc(value)
      .get();
    const uid = slugSnapshot.exists ? slugSnapshot.data()?.uid : undefined;
    if (uid) {
      const bySlug = await this.getByUid(uid);
      if (
        bySlug &&
        bySlug.active &&
        bySlug.published &&
        bySlug.deletedAt == null
      ) {
        return this.serialize(bySlug);
      }
    }
    throw new NotFoundException('template not found');
  }

  private async list(
    query: TemplateListQueryDto,
    baseFilter: Record<string, unknown>,
  ) {
    const snapshot = await this.firebaseService
      .getFirestore()
      .collection(COLLECTION)
      .limit(SCAN_LIMIT + 1)
      .get();
    const truncated = snapshot.size > SCAN_LIMIT;
    const filtered = snapshot.docs
      .slice(0, SCAN_LIMIT)
      .map((doc) => doc.data())
      .filter((item) => {
        for (const [key, expected] of Object.entries(baseFilter)) {
          if (key === 'deletedAt' && expected === null) {
            if (item.deletedAt != null) return false;
          } else if (item[key] !== expected) {
            return false;
          }
        }
        if (query.access && item.access !== query.access) return false;
        if (
          query.packageUid &&
          !(item.packageUids || []).includes(query.packageUid)
        )
          return false;
        if (query.search) {
          const search = query.search.toLocaleLowerCase();
          if (
            !String(item.name || '')
              .toLocaleLowerCase()
              .includes(search) &&
            !String(item.slug || '')
              .toLocaleLowerCase()
              .includes(search)
          )
            return false;
        }
        return true;
      });
    const sortField = SORT_FIELDS.has(query.sort) ? query.sort : 'sortOrder';
    const direction = query.order === 'desc' ? -1 : 1;
    filtered.sort(
      (a, b) =>
        this.compare(a[sortField], b[sortField]) * direction ||
        String(a.uid).localeCompare(String(b.uid)),
    );
    const skip = (query.page - 1) * query.perPage;
    return {
      data: filtered
        .slice(skip, skip + query.perPage)
        .map((item) => this.serialize(item)),
      total: filtered.length,
      page: query.page,
      perPage: query.perPage,
      ...(truncated ? { truncated: true } : {}),
    };
  }

  private async updateLifecycle(uid: string, update: Record<string, unknown>) {
    const firestore = this.firebaseService.getFirestore();
    const ref = firestore.collection(COLLECTION).doc(uid);
    let result: Record<string, any> | undefined;
    await firestore.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(ref);
      if (!snapshot.exists) throw new NotFoundException('template not found');
      result = { ...snapshot.data(), ...update, updatedAt: new Date() };
      transaction.set(ref, result);
    });
    return this.serialize(result);
  }

  private async assertPackagesExist(
    packageUids: string[],
    requireActive: boolean,
  ) {
    if (!packageUids.length) return;
    const firestore = this.firebaseService.getFirestore();
    const snapshots = await Promise.all(
      packageUids.map((uid) =>
        firestore.collection(SUBSCRIPTION_COLLECTION).doc(uid).get(),
      ),
    );
    const available = snapshots.every((snapshot) => {
      if (!snapshot.exists) return false;
      const packageData = snapshot.data();
      return (
        packageData.deleted_at == null &&
        (!requireActive || packageData.active === true)
      );
    });
    if (!available)
      throw new BadRequestException(
        'one or more pricing packages are unavailable',
      );
  }

  private async getByUid(uid: string) {
    const snapshot = await this.firebaseService
      .getFirestore()
      .collection(COLLECTION)
      .doc(uid)
      .get();
    return snapshot.exists ? snapshot.data() : null;
  }

  private uniqueStrings(values: string[] = []) {
    return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
  }

  private normalizeSlug(value: string) {
    const slug = String(value || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    if (!slug)
      throw new BadRequestException('a valid template slug is required');
    return slug;
  }

  private serialize<T>(value: T): T {
    return this.firebaseService.serializeFirestoreData(value) as T;
  }

  private compare(left: any, right: any) {
    if (left == null && right == null) return 0;
    if (left == null) return -1;
    if (right == null) return 1;
    const leftValue = this.comparableValue(left);
    const rightValue = this.comparableValue(right);
    if (typeof leftValue === 'number' && typeof rightValue === 'number') {
      return leftValue - rightValue;
    }
    return String(leftValue).localeCompare(String(rightValue));
  }

  private comparableValue(value: any) {
    if (value instanceof Date) return value.getTime();
    if (typeof value?.toDate === 'function') return value.toDate().getTime();
    return value;
  }
}
