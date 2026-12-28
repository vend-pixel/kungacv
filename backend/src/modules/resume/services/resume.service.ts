// THIRD PARTY IMPORTS
import { Injectable, NotFoundException } from '@nestjs/common';
import { Timestamp } from 'firebase-admin/firestore';
import { nanoid } from 'nanoid';

// INNER IMPORTS
import { FirebaseService } from '../../firebase/firebase.service';
import { CreateResumeDto, UpdateResumeDto } from '../dto';

type ResumeRecord = {
  resume_uid: string;
  user_uid: string;
  title: string;
  template: string;
  content: Record<string, any>;
  createdAt: Date;
  updatedAt: Date;
};

@Injectable()
export class ResumeService {
  constructor(private readonly firebaseService: FirebaseService) {}

  async list(user: any) {
    const snapshot = await this.getCollection()
      .where('user_uid', '==', user.uid)
      .orderBy('updatedAt', 'desc')
      .get();

    return snapshot.docs.map((doc) => {
      const resume = { ...doc.data() };
      delete resume.content;
      return this.toResponse(resume);
    });
  }

  async create(user: any, dto: CreateResumeDto) {
    const now = new Date();
    const resume: ResumeRecord = {
      resume_uid: nanoid(),
      user_uid: user.uid,
      title: dto.title?.trim() || 'Untitled resume',
      template: dto.template || 'standard',
      content: dto.content || {},
      createdAt: now,
      updatedAt: now,
    };

    await this.getCollection().doc(resume.resume_uid).set(resume);
    return this.toResponse(resume);
  }

  async getOne(user: any, resumeUid: string) {
    const snapshot = await this.getCollection().doc(resumeUid).get();
    const resume = snapshot.exists ? snapshot.data() : undefined;
    if (!resume || resume.user_uid !== user.uid) {
      throw new NotFoundException('resume not found');
    }
    return this.toResponse(resume);
  }

  async update(user: any, resumeUid: string, dto: UpdateResumeDto) {
    const resume = await this.getOne(user, resumeUid);
    const updates: Record<string, any> = {
      content: dto.content,
      updatedAt: new Date(),
    };
    if (dto.title !== undefined) {
      updates.title = dto.title.trim() || 'Untitled resume';
    }
    if (dto.template !== undefined) {
      updates.template = dto.template;
    }

    await this.getCollection().doc(resumeUid).update(updates);
    return this.toResponse({ ...resume, ...updates });
  }

  async remove(user: any, resumeUid: string) {
    const resume = await this.getOne(user, resumeUid);
    await this.getCollection().doc(resumeUid).delete();
    return { resume_uid: resume.resume_uid, deleted: true };
  }

  async duplicate(user: any, resumeUid: string) {
    const source = await this.getOne(user, resumeUid);
    return this.create(user, {
      title: `Copy of ${source.title}`,
      template: source.template,
      content: source.content || {},
    });
  }

  private getCollection() {
    return this.firebaseService.getFirestore().collection('webResumes');
  }

  private toResponse(resume: Record<string, any>): Record<string, any> {
    return {
      ...resume,
      createdAt: this.toDate(resume.createdAt),
      updatedAt: this.toDate(resume.updatedAt),
    };
  }

  private toDate(
    value: Date | Timestamp | string | undefined,
  ): Date | undefined {
    if (value instanceof Timestamp) return value.toDate();
    if (value instanceof Date) return value;
    if (typeof value === 'string') return new Date(value);
    return value;
  }
}
