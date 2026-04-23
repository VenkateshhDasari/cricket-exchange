import { db } from "./db";

export type AuditInput = {
  actorType: "USER" | "ADMIN" | "SYSTEM";
  actorId?: number;
  action: string;
  subjectType?: string;
  subjectId?: number;
  metadata?: Record<string, unknown>;
  ip?: string;
};

export async function audit(input: AuditInput) {
  return db.auditEvent.create({
    data: {
      actorType: input.actorType,
      actorId: input.actorId,
      action: input.action,
      subjectType: input.subjectType,
      subjectId: input.subjectId,
      metadata: JSON.stringify(input.metadata ?? {}),
      ip: input.ip
    }
  });
}
