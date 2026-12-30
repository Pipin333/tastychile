import { query, withTransaction } from "@/lib/db";
import { hashPassword, logAudit, type SessionUser, type UserRole } from "@/lib/auth";
import { DomainError } from "@/lib/domain-errors";
import { createPartnerInTx } from "./partners";

export async function listUsers(actor: SessionUser) {
  if (actor.role !== "ADMIN") {
    throw new DomainError(
      "Solo un administrador puede gestionar usuarios del sistema.",
      403,
      "FORBIDDEN"
    );
  }

  const res = await query<{
    id: string;
    email: string;
    name: string;
    role: UserRole;
    phone: string | null;
    is_active: boolean;
    can_register_settlements: boolean;
    partner_id: string | null;
    partner_name: string | null;
    created_at: Date;
  }>(
    `SELECT u.id, u.email, u.name, u.role, u.phone, u.is_active,
            u.can_register_settlements, p.id AS partner_id, p.name AS partner_name, u.created_at
     FROM users u
     LEFT JOIN partners p ON p.user_id = u.id
     ORDER BY u.role ASC, u.name ASC`
  );

  return res.rows.map((r) => ({
    id: r.id,
    email: r.email,
    name: r.name,
    role: r.role,
    phone: r.phone,
    isActive: r.is_active,
    canRegisterSettlements: r.can_register_settlements,
    partnerId: r.partner_id,
    partnerName: r.partner_name,
    createdAt: r.created_at.toISOString(),
  }));
}

export async function createUserAccount(
  input: {
    email: string;
    name: string;
    password: string;
    role: UserRole;
    phone?: string | null;
    canRegisterSettlements?: boolean;
    linkPartnerId?: string | null;
    createPartnerProfile?: boolean;
  },
  actor: SessionUser
) {
  if (actor.role !== "ADMIN") {
    throw new DomainError(
      "Solo un administrador puede crear usuarios.",
      403,
      "FORBIDDEN"
    );
  }

  if (input.password.length < 8) {
    throw new DomainError(
      "La contraseña debe tener al menos 8 caracteres.",
      400,
      "WEAK_PASSWORD"
    );
  }

  if (input.linkPartnerId && input.createPartnerProfile) {
    throw new DomainError(
      "Elige vincular una ficha de socio existente o crear una nueva, pero no ambas a la vez.",
      400,
      "CONFLICTING_PARTNER_OPTIONS"
    );
  }

  return withTransaction(async (client) => {
    const email = input.email.trim().toLowerCase();
    const cleanName = input.name.trim();
    const cleanPhone = input.phone?.trim() || null;

    const res = await query<{ id: string }>(
      `INSERT INTO users (email, name, password_hash, role, phone, can_register_settlements)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id`,
      [
        email,
        cleanName,
        hashPassword(input.password),
        input.role,
        cleanPhone,
        Boolean(input.canRegisterSettlements),
      ],
      client
    );
    const userId = res.rows[0].id;

    let linkedPartnerId: string | null = null;
    let linkedPartnerName: string | null = null;

    if (input.linkPartnerId) {
      const pRes = await query<{ id: string; name: string; user_id: string | null }>(
        "SELECT id, name, user_id FROM partners WHERE id = $1 FOR UPDATE",
        [input.linkPartnerId],
        client
      );
      const partner = pRes.rows[0];
      if (!partner) {
        throw new DomainError(
          "La ficha de socio seleccionada no existe.",
          404,
          "PARTNER_NOT_FOUND"
        );
      }
      if (partner.user_id && partner.user_id !== userId) {
        throw new DomainError(
          `La ficha de socio "${partner.name}" ya está vinculada a otro usuario.`,
          409,
          "PARTNER_ALREADY_LINKED"
        );
      }
      await query(
        `UPDATE partners
         SET user_id = $1,
             email = COALESCE(email, $2),
             phone = COALESCE(phone, $3),
             updated_at = NOW()
         WHERE id = $4`,
        [userId, email, cleanPhone, partner.id],
        client
      );
      linkedPartnerId = partner.id;
      linkedPartnerName = partner.name;
    } else if (input.createPartnerProfile) {
      const createdPartner = await createPartnerInTx(
        {
          userId,
          name: cleanName,
          email,
          phone: cleanPhone,
        },
        actor,
        client
      );
      linkedPartnerId = createdPartner.id;
      linkedPartnerName = createdPartner.name;
    }

    await logAudit(
      {
        user: actor,
        action: "USER_CREATE",
        entityType: "USER",
        entityId: userId,
        afterData: {
          email,
          name: cleanName,
          role: input.role,
          canRegisterSettlements: Boolean(input.canRegisterSettlements),
          linkedPartnerId,
          createPartnerProfile: Boolean(input.createPartnerProfile),
        },
      },
      client
    );

    return {
      id: userId,
      email,
      role: input.role,
      partnerId: linkedPartnerId,
      partnerName: linkedPartnerName,
    };
  });
}

export async function updateUserAccount(
  targetUserId: string,
  input: {
    name?: string;
    role?: UserRole;
    isActive?: boolean;
    canRegisterSettlements?: boolean;
    password?: string;
    linkPartnerId?: string | null;
  },
  actor: SessionUser
) {
  if (actor.role !== "ADMIN") {
    throw new DomainError(
      "Solo un administrador puede modificar cuentas de usuario.",
      403,
      "FORBIDDEN"
    );
  }

  if (targetUserId === actor.id && input.isActive === false) {
    throw new DomainError(
      "No puedes desactivar tu propia cuenta administradora activa.",
      400,
      "CANNOT_DEACTIVATE_SELF"
    );
  }

  if (input.password !== undefined && input.password.length < 8) {
    throw new DomainError(
      "La nueva contraseña debe tener al menos 8 caracteres.",
      400,
      "WEAK_PASSWORD"
    );
  }

  return withTransaction(async (client) => {
    const existingRes = await query<{
      id: string;
      email: string;
      phone: string | null;
    }>(
      "SELECT id, email, phone FROM users WHERE id = $1 FOR UPDATE",
      [targetUserId],
      client
    );
    const existingUser = existingRes.rows[0];
    if (!existingUser) {
      throw new DomainError("Usuario no encontrado.", 404, "USER_NOT_FOUND");
    }

    const fields: string[] = [];
    const values: unknown[] = [];

    const add = (col: string, val: unknown) => {
      values.push(val);
      fields.push(`${col} = $${values.length}`);
    };

    if (input.name !== undefined) add("name", input.name.trim());
    if (input.role !== undefined) add("role", input.role);
    if (input.isActive !== undefined) add("is_active", input.isActive);
    if (input.canRegisterSettlements !== undefined) {
      add("can_register_settlements", input.canRegisterSettlements);
    }
    if (input.password !== undefined) {
      add("password_hash", hashPassword(input.password));
    }

    if (fields.length > 0) {
      fields.push("updated_at = NOW()");
      values.push(targetUserId);
      await query(
        `UPDATE users SET ${fields.join(", ")} WHERE id = $${values.length}`,
        values,
        client
      );
    }

    if (input.linkPartnerId !== undefined) {
      if (input.linkPartnerId) {
        const pRes = await query<{ id: string; name: string; user_id: string | null }>(
          "SELECT id, name, user_id FROM partners WHERE id = $1 FOR UPDATE",
          [input.linkPartnerId],
          client
        );
        const targetPartner = pRes.rows[0];
        if (!targetPartner) {
          throw new DomainError(
            "La ficha de socio seleccionada no existe.",
            404,
            "PARTNER_NOT_FOUND"
          );
        }
        if (targetPartner.user_id && targetPartner.user_id !== targetUserId) {
          throw new DomainError(
            `La ficha de socio "${targetPartner.name}" ya está vinculada a otro usuario.`,
            409,
            "PARTNER_ALREADY_LINKED"
          );
        }
      }

      await query(
        "UPDATE partners SET user_id = NULL, updated_at = NOW() WHERE user_id = $1",
        [targetUserId],
        client
      );
      if (input.linkPartnerId) {
        await query(
          `UPDATE partners
           SET user_id = $1,
               email = COALESCE(email, $2),
               phone = COALESCE(phone, $3),
               updated_at = NOW()
           WHERE id = $4`,
          [targetUserId, existingUser.email, existingUser.phone, input.linkPartnerId],
          client
        );
      }
    }

    if (input.isActive === false) {
      await query("DELETE FROM sessions WHERE user_id = $1", [targetUserId], client);
    }

    await logAudit(
      {
        user: actor,
        action: "USER_UPDATE",
        entityType: "USER",
        entityId: targetUserId,
        afterData: {
          name: input.name,
          role: input.role,
          isActive: input.isActive,
          canRegisterSettlements: input.canRegisterSettlements,
          passwordChanged: Boolean(input.password),
          linkPartnerId: input.linkPartnerId,
        },
      },
      client
    );

    return { id: targetUserId, updated: true };
  });
}

export async function listAuditLogs(actor: SessionUser, limit: number = 100) {
  if (actor.role !== "ADMIN") {
    throw new DomainError(
      "Solo un administrador puede consultar el registro de auditoría.",
      403,
      "FORBIDDEN"
    );
  }

  const res = await query<{
    id: string;
    user_email: string | null;
    user_role: string | null;
    action: string;
    entity_type: string;
    entity_id: string | null;
    before_data: unknown;
    after_data: unknown;
    metadata: unknown;
    ip_address: string | null;
    created_at: Date;
  }>(
    `SELECT id, user_email, user_role, action, entity_type, entity_id,
            before_data, after_data, metadata, ip_address, created_at
     FROM audit_logs
     ORDER BY created_at DESC, id DESC
     LIMIT $1`,
    [Math.min(300, Math.max(1, limit))]
  );

  return res.rows.map((r) => ({
    id: Number(r.id),
    userEmail: r.user_email,
    userRole: r.user_role,
    action: r.action,
    entityType: r.entity_type,
    entityId: r.entity_id,
    beforeData: r.before_data,
    afterData: r.after_data,
    metadata: r.metadata,
    ipAddress: r.ip_address,
    createdAt: r.created_at.toISOString(),
  }));
}
