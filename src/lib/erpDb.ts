import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  db,
  handleFirestoreError,
  OperationType,
  PLATFORM_OWNER_EMAIL,
} from './firebase';
import {
  DEFAULT_ROLE_TEMPLATES,
  ERP_MODULES,
  flattenPermissionMatrix,
  ModulePermissionMap,
  PlatformAuditLog,
  PlatformNotification,
  PlatformPayment,
  PlatformSettings,
  PortalKind,
  PortalSession,
  SchoolEntityDoc,
  SchoolMember,
  SchoolRecord,
  SubscriptionPlan,
} from './types';

export function makeId(prefix = 'rec'): string {
  const rand = Math.random().toString(36).slice(2, 8);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export function tsToIso(value: any): string {
  if (!value) return new Date().toISOString();
  if (typeof value === 'string') return value;
  if (typeof value?.toDate === 'function') return value.toDate().toISOString();
  if (typeof value?.seconds === 'number') return new Date(value.seconds * 1000).toISOString();
  return new Date(value).toISOString();
}

function normalizeEmail(email: string): string {
  return String(email || '').trim().toLowerCase();
}

function buildAccessEmails(base: Array<string | null | undefined>, extra?: string | null): string[] {
  const merged = [
    PLATFORM_OWNER_EMAIL,
    ...base.filter(Boolean).map((e) => normalizeEmail(String(e))),
    extra ? normalizeEmail(extra) : '',
  ].filter(Boolean);
  return Array.from(new Set(merged)).slice(0, 95);
}

function cleanPayload<T>(val: T): T {
  if (Array.isArray(val)) {
    return val.map((v) => cleanPayload(v)) as unknown as T;
  }
  if (val && typeof val === 'object' && !(val instanceof Date)) {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(val as Record<string, any>)) {
      if (v !== undefined) {
        out[k] = cleanPayload(v);
      }
    }
    return out as T;
  }
  return val;
}

// WebCrypto PBKDF2-like SHA-256 credential hashing for sub-account portal verification
export async function hashSecret(password: string, existingSalt?: string): Promise<{ salt: string; hash: string }> {
  const salt = existingSalt || makeId('slt');
  const data = new TextEncoder().encode(`${salt}::${password}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  const hash = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return { salt, hash };
}

export async function verifySecret(password: string, salt: string, expectedHash: string): Promise<boolean> {
  const { hash } = await hashSecret(password, salt);
  return hash === expectedHash;
}

export function isOwnerEmail(email: string | null | undefined): boolean {
  return normalizeEmail(email || '') === PLATFORM_OWNER_EMAIL;
}

// ============================================================================
// BOOTSTRAP & USER SYNC
// ============================================================================

export async function ensurePlatformInitialized(user: User): Promise<void> {
  const email = normalizeEmail(user.email || '');
  const uid = user.uid;

  try {
    // 1. User profile + private doc
    const userRef = doc(db, 'users', uid);
    const userSnap = await getDoc(userRef);
    const owner = isOwnerEmail(email);

    if (!userSnap.exists()) {
      await setDoc(userRef, {
        uid,
        displayName: (user.displayName || email.split('@')[0] || 'User').slice(0, 120),
        roleKeys: owner ? ['super_admin'] : [],
        status: 'ACTIVE',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    const privRef = doc(db, 'users', uid, 'private', 'profile');
    const privSnap = await getDoc(privRef);
    if (!privSnap.exists()) {
      await setDoc(privRef, {
        uid,
        email,
        schoolIds: [],
        updatedAt: serverTimestamp(),
      });
    }

    if (!owner) return;

    // 2. Owner admin marker
    const adminRef = doc(db, 'admins', uid);
    const adminSnap = await getDoc(adminRef);
    if (!adminSnap.exists()) {
      await setDoc(adminRef, {
        uid,
        email,
        createdAt: serverTimestamp(),
      });
    }

    // 3. Default platform settings
    const settingsRef = doc(db, 'platform_settings', 'global');
    const settingsSnap = await getDoc(settingsRef);
    if (!settingsSnap.exists()) {
      await setDoc(settingsRef, {
        platformName: 'School Office Suite',
        supportEmail: email,
        maintenanceMode: false,
        defaultTimezone: 'Asia/Kolkata',
        currency: 'INR',
        receiptPrefix: 'REC',
        defaultPlan: 'Pro',
        allowSelfSignup: false,
        updatedByUid: uid,
        updatedAt: serverTimestamp(),
      });
    }

    // 4. Default subscription plans
    const planSeeds: Array<Omit<SubscriptionPlan, 'createdAt'>> = [
      {
        id: 'plan_standard',
        name: 'Standard',
        billingCycle: 'Monthly',
        price: 7500,
        studentLimit: 500,
        moduleAccess: ['students', 'staff', 'attendance', 'fees', 'academics'],
        isActive: true,
      },
      {
        id: 'plan_pro',
        name: 'Pro',
        billingCycle: 'Monthly',
        price: 15000,
        studentLimit: 2000,
        moduleAccess: ['students', 'staff', 'attendance', 'fees', 'academics', 'payroll', 'transport', 'hostel', 'library', 'inventory'],
        isActive: true,
      },
      {
        id: 'plan_enterprise',
        name: 'Enterprise',
        billingCycle: 'Yearly',
        price: 150000,
        studentLimit: null,
        moduleAccess: ['*'],
        isActive: true,
      },
    ];

    for (const plan of planSeeds) {
      const pRef = doc(db, 'subscription_plans', plan.id);
      const pSnap = await getDoc(pRef);
      if (!pSnap.exists()) {
        await setDoc(pRef, { ...plan, createdAt: serverTimestamp() });
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'bootstrap');
  }
}

// ============================================================================
// SUPER ADMIN OPERATIONS
// ============================================================================

export async function listSchools(authUser: User): Promise<SchoolRecord[]> {
  const email = normalizeEmail(authUser.email || '');
  try {
    const colRef = collection(db, 'schools');
    const q = isOwnerEmail(email)
      ? query(colRef)
      : query(colRef, where('accessEmails', 'array-contains', email));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as SchoolRecord)
      .sort((a, b) => tsToIso(b.createdAt).localeCompare(tsToIso(a.createdAt)));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'schools');
  }
}

export async function createSchoolWithAdmin(
  authUser: User,
  input: {
    registrationNo: string;
    name: string;
    type: string;
    address: string;
    city: string;
    state: string;
    postalCode: string;
    phone: string;
    email: string;
    principalName?: string;
    studentCount?: number;
    teacherCount?: number;
    planName: string;
    billingCycle: 'Monthly' | 'Quarterly' | 'Yearly';
    planPrice: number;
    adminName: string;
    adminEmail: string;
    adminPhone: string;
    adminPassword: string;
  },
): Promise<SchoolRecord> {
  const schoolId = makeId('sch');
  const memberId = makeId('mem');
  const credId = makeId('crd');
  const auditId = makeId('aud');
  const notifId = makeId('ntf');
  const code = input.registrationNo.replace(/[^a-zA-Z0-9]/g, '').slice(-8).toUpperCase() || makeId('CD').slice(0, 8).toUpperCase();
  const adminEmail = normalizeEmail(input.adminEmail);
  const schoolEmail = normalizeEmail(input.email);
  const accessEmails = buildAccessEmails([adminEmail, schoolEmail, authUser.email]);

  const now = new Date();
  const endsAt = new Date(now);
  endsAt.setDate(endsAt.getDate() + (input.billingCycle === 'Yearly' ? 365 : input.billingCycle === 'Quarterly' ? 90 : 30));

  const schoolDoc: SchoolRecord = {
    id: schoolId,
    registrationNo: input.registrationNo.trim(),
    code,
    name: input.name.trim(),
    type: input.type || 'CBSE',
    address: input.address.trim(),
    city: input.city.trim(),
    state: input.state.trim(),
    postalCode: input.postalCode.trim(),
    phone: input.phone.trim(),
    email: schoolEmail,
    principalName: (input.principalName || input.adminName).trim(),
    studentCount: Number(input.studentCount) || 0,
    teacherCount: Number(input.teacherCount) || 0,
    status: 'ACTIVE',
    planName: input.planName || 'Pro',
    billingCycle: input.billingCycle || 'Monthly',
    planPrice: Number(input.planPrice) || 15000,
    subscriptionStatus: 'ACTIVE',
    subscriptionStartsAt: now.toISOString(),
    subscriptionEndsAt: endsAt.toISOString(),
    primaryAdminName: input.adminName.trim(),
    primaryAdminEmail: adminEmail,
    primaryAdminPhone: input.adminPhone.trim(),
    accessEmails,
    createdByUid: authUser.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const { salt, hash } = await hashSecret(input.adminPassword);

  const adminMatrix = DEFAULT_ROLE_TEMPLATES[0].matrix;
  const adminPerms = ['*', ...flattenPermissionMatrix(adminMatrix)];

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'schools', schoolId), schoolDoc);

    // Primary School Admin Member
    batch.set(doc(db, 'schools', schoolId, 'members', memberId), {
      id: memberId,
      schoolId,
      recordType: 'member',
      status: 'ACTIVE',
      userEmail: adminEmail,
      accessEmails,
      payload: {
        id: memberId,
        schoolId,
        userEmail: adminEmail,
        name: input.adminName.trim(),
        phone: input.adminPhone.trim(),
        roleKey: 'school_admin',
        roleName: 'School Admin',
        departmentId: null,
        canCreateSubordinates: true,
        permissions: adminPerms,
        permissionMatrix: adminMatrix,
        active: true,
        linkedStudentIds: [],
      },
      createdByUid: authUser.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // Credential verifier for sub-account portal sign-in
    batch.set(doc(db, 'schools', schoolId, 'credentials', credId), {
      id: credId,
      schoolId,
      recordType: 'credential',
      status: 'ACTIVE',
      userEmail: adminEmail,
      accessEmails,
      payload: {
        email: adminEmail,
        salt,
        hash,
        roleKey: 'school_admin',
        memberId,
        name: input.adminName.trim(),
        active: true,
      },
      createdByUid: authUser.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // If owner created it and adminEmail == owner email, bind uid_role directly
    if (adminEmail === normalizeEmail(authUser.email || '')) {
      batch.set(doc(db, 'schools', schoolId, 'uid_roles', authUser.uid), {
        uid: authUser.uid,
        schoolId,
        memberId,
        email: adminEmail,
        roleKey: 'school_admin',
        permissions: adminPerms.slice(0, 75),
        active: true,
        createdAt: serverTimestamp(),
      });
    }

    // Seed default custom roles in the school so Role Matrix is immediately ready
    for (const tpl of DEFAULT_ROLE_TEMPLATES) {
      const roleId = `role_${tpl.key}`;
      batch.set(doc(db, 'schools', schoolId, 'custom_roles', roleId), {
        id: roleId,
        schoolId,
        recordType: 'custom_role',
        status: 'ACTIVE',
        accessEmails,
        payload: {
          key: tpl.key,
          name: tpl.name,
          description: tpl.description,
          isSystem: true,
          matrix: tpl.matrix,
          permissions: flattenPermissionMatrix(tpl.matrix),
        },
        createdByUid: authUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    // Platform Audit Log & Welcome Notification
    batch.set(doc(db, 'platform_audit_logs', auditId), {
      id: auditId,
      schoolId,
      schoolName: schoolDoc.name,
      actorUid: authUser.uid,
      actorName: authUser.displayName || authUser.email || 'Super Admin',
      action: 'SCHOOL_CREATED',
      targetType: 'School',
      targetId: schoolDoc.registrationNo,
      details: { plan: schoolDoc.planName, adminEmail },
      createdAt: serverTimestamp(),
    });

    batch.set(doc(db, 'notifications', notifId), {
      id: notifId,
      schoolId,
      schoolName: schoolDoc.name,
      userEmail: adminEmail,
      title: `School Onboarded: ${schoolDoc.name}`,
      body: `Registration ${schoolDoc.registrationNo} activated on ${schoolDoc.planName} (${schoolDoc.billingCycle}). Primary Admin: ${input.adminName}.`,
      category: 'SCHOOL_ONBOARD',
      accessEmails,
      createdByUid: authUser.uid,
      createdAt: serverTimestamp(),
    });

    await batch.commit();
    return {
      ...schoolDoc,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `schools/${schoolId}`);
  }
}

export async function updateSchoolStatus(
  authUser: User,
  schoolId: string,
  status: 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED',
  schoolName?: string,
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'schools', schoolId), {
      status,
      updatedAt: serverTimestamp(),
    });
    const auditId = makeId('aud');
    batch.set(doc(db, 'platform_audit_logs', auditId), {
      id: auditId,
      schoolId,
      schoolName: schoolName || schoolId,
      actorUid: authUser.uid,
      actorName: authUser.displayName || authUser.email || 'Super Admin',
      action: status === 'ACTIVE' ? 'SCHOOL_ACTIVATED' : status === 'SUSPENDED' ? 'SCHOOL_SUSPENDED' : 'SCHOOL_ARCHIVED',
      targetType: 'School',
      targetId: schoolId,
      details: { status },
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `schools/${schoolId}`);
  }
}

export async function updateSchoolProfile(
  schoolId: string,
  patch: Partial<Pick<SchoolRecord, 'name' | 'phone' | 'email' | 'address' | 'city' | 'state' | 'postalCode' | 'principalName'>>,
): Promise<void> {
  try {
    await updateDoc(doc(db, 'schools', schoolId), {
      ...cleanPayload(patch),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `schools/${schoolId}`);
  }
}

export async function listPayments(authUser: User): Promise<PlatformPayment[]> {
  const email = normalizeEmail(authUser.email || '');
  try {
    const q = isOwnerEmail(email)
      ? query(collection(db, 'payments'))
      : query(collection(db, 'payments'), where('accessEmails', 'array-contains', email));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as PlatformPayment)
      .sort((a, b) => tsToIso(b.submittedAt).localeCompare(tsToIso(a.submittedAt)));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'payments');
  }
}

export async function submitPlatformPayment(
  authUser: User,
  school: SchoolRecord,
  payload: { amount: number; utr: string; paymentMode: string; planName: string; billingCycle: string; remarks?: string },
): Promise<PlatformPayment> {
  const paymentId = makeId('pay');
  const receiptNumber = `SA-${Date.now().toString().slice(-6)}`;
  const docData: PlatformPayment = {
    id: paymentId,
    schoolId: school.id,
    schoolName: school.name,
    planName: payload.planName,
    billingCycle: payload.billingCycle,
    amount: Number(payload.amount),
    utr: payload.utr.trim(),
    paymentMode: payload.paymentMode,
    status: 'PENDING',
    remarks: payload.remarks || '',
    receiptNumber,
    accessEmails: buildAccessEmails(school.accessEmails, authUser.email),
    createdByUid: authUser.uid,
    submittedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'payments', paymentId), docData);
    return { ...docData, submittedAt: new Date().toISOString() };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `payments/${paymentId}`);
  }
}

export async function verifyPlatformPayment(
  authUser: User,
  payment: PlatformPayment,
  decision: 'VERIFIED' | 'REJECTED',
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'payments', payment.id), {
      status: decision,
      verifiedAt: serverTimestamp(),
      verifiedByUid: authUser.uid,
    });

    if (decision === 'VERIFIED') {
      const nextEnd = new Date();
      nextEnd.setDate(nextEnd.getDate() + (payment.billingCycle === 'Yearly' ? 365 : payment.billingCycle === 'Quarterly' ? 90 : 30));
      batch.update(doc(db, 'schools', payment.schoolId), {
        subscriptionStatus: 'ACTIVE',
        planName: payment.planName || 'Pro',
        billingCycle: (payment.billingCycle as any) || 'Monthly',
        planPrice: Number(payment.amount),
        subscriptionEndsAt: nextEnd.toISOString(),
        status: 'ACTIVE',
        updatedAt: serverTimestamp(),
      });
    }

    const auditId = makeId('aud');
    batch.set(doc(db, 'platform_audit_logs', auditId), {
      id: auditId,
      schoolId: payment.schoolId,
      schoolName: payment.schoolName,
      actorUid: authUser.uid,
      actorName: authUser.displayName || authUser.email || 'Super Admin',
      action: `PAYMENT_${decision}`,
      targetType: 'Payment',
      targetId: payment.utr,
      details: { amount: payment.amount, paymentId: payment.id },
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `payments/${payment.id}`);
  }
}

export async function listSubscriptionPlans(authUser: User): Promise<SubscriptionPlan[]> {
  const email = normalizeEmail(authUser.email || '');
  try {
    const q = isOwnerEmail(email)
      ? query(collection(db, 'subscription_plans'))
      : query(collection(db, 'subscription_plans'), where('isActive', '==', true));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as SubscriptionPlan).sort((a, b) => a.price - b.price);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'subscription_plans');
  }
}

export async function saveSubscriptionPlan(
  plan: Omit<SubscriptionPlan, 'createdAt'> & { isNew?: boolean },
): Promise<void> {
  const id = plan.id || makeId('plan');
  try {
    if (plan.isNew) {
      await setDoc(doc(db, 'subscription_plans', id), {
        id,
        name: plan.name,
        billingCycle: plan.billingCycle,
        price: Number(plan.price),
        studentLimit: plan.studentLimit == null ? null : Number(plan.studentLimit),
        moduleAccess: plan.moduleAccess || ['*'],
        isActive: plan.isActive,
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'subscription_plans', id), {
        name: plan.name,
        billingCycle: plan.billingCycle,
        price: Number(plan.price),
        studentLimit: plan.studentLimit == null ? null : Number(plan.studentLimit),
        moduleAccess: plan.moduleAccess || ['*'],
        isActive: plan.isActive,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `subscription_plans/${id}`);
  }
}

export async function listPlatformNotifications(authUser: User, schoolId?: string): Promise<PlatformNotification[]> {
  const email = normalizeEmail(authUser.email || '');
  try {
    const q = isOwnerEmail(email)
      ? query(collection(db, 'notifications'))
      : query(collection(db, 'notifications'), where('accessEmails', 'array-contains', email));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as PlatformNotification)
      .filter((n) => (!schoolId ? true : n.schoolId === schoolId || !n.schoolId))
      .sort((a, b) => tsToIso(b.createdAt).localeCompare(tsToIso(a.createdAt)));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'notifications');
  }
}

export async function createNotification(
  authUser: User,
  input: {
    schoolId?: string;
    schoolName?: string;
    userEmail?: string;
    title: string;
    body: string;
    category: string;
    accessEmails: string[];
  },
): Promise<void> {
  const id = makeId('ntf');
  try {
    await setDoc(doc(db, 'notifications', id), {
      id,
      schoolId: input.schoolId || undefined,
      schoolName: input.schoolName || undefined,
      userEmail: input.userEmail ? normalizeEmail(input.userEmail) : undefined,
      title: input.title.slice(0, 180),
      body: input.body.slice(0, 2000),
      category: input.category || 'GENERAL',
      readAt: null,
      accessEmails: buildAccessEmails(input.accessEmails, input.userEmail),
      createdByUid: authUser.uid,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `notifications/${id}`);
  }
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', notificationId), {
      readAt: new Date().toISOString(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `notifications/${notificationId}`);
  }
}

export async function listPlatformAuditLogs(): Promise<PlatformAuditLog[]> {
  try {
    const snap = await getDocs(collection(db, 'platform_audit_logs'));
    return snap.docs
      .map((d) => d.data() as PlatformAuditLog)
      .sort((a, b) => tsToIso(b.createdAt).localeCompare(tsToIso(a.createdAt)));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'platform_audit_logs');
  }
}

export async function getPlatformSettings(): Promise<PlatformSettings | null> {
  try {
    const snap = await getDoc(doc(db, 'platform_settings', 'global'));
    return snap.exists() ? (snap.data() as PlatformSettings) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'platform_settings/global');
  }
}

export async function savePlatformSettings(authUser: User, settings: Partial<PlatformSettings>): Promise<void> {
  try {
    await setDoc(doc(db, 'platform_settings', 'global'), {
      platformName: settings.platformName || 'School Office Suite',
      supportEmail: settings.supportEmail || '',
      supportPhone: settings.supportPhone || '',
      maintenanceMode: Boolean(settings.maintenanceMode),
      defaultTimezone: settings.defaultTimezone || 'Asia/Kolkata',
      currency: settings.currency || 'INR',
      receiptPrefix: settings.receiptPrefix || 'REC',
      defaultPlan: settings.defaultPlan || 'Pro',
      allowSelfSignup: Boolean(settings.allowSelfSignup),
      updatedByUid: authUser.uid,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'platform_settings/global');
  }
}

// ============================================================================
// MULTI-TENANT SCHOOL SUBCOLLECTION ENGINE
// ============================================================================

async function getSchoolAccessEmails(schoolId: string): Promise<string[]> {
  const snap = await getDoc(doc(db, 'schools', schoolId));
  if (!snap.exists()) return [PLATFORM_OWNER_EMAIL];
  const data = snap.data() as SchoolRecord;
  return buildAccessEmails(data.accessEmails || [], data.primaryAdminEmail);
}

export async function listSchoolSubcollection<T = Record<string, any>>(
  schoolId: string,
  subcollection: string,
  authUser: User,
): Promise<Array<SchoolEntityDoc<T>>> {
  const email = normalizeEmail(authUser.email || '');
  const path = `schools/${schoolId}/${subcollection}`;
  try {
    const colRef = collection(db, 'schools', schoolId, subcollection);
    const q = isOwnerEmail(email)
      ? query(colRef)
      : query(colRef, where('accessEmails', 'array-contains', email));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as SchoolEntityDoc<T>)
      .sort((a, b) => tsToIso(b.createdAt).localeCompare(tsToIso(a.createdAt)));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createSchoolRecord<T extends Record<string, any>>(params: {
  schoolId: string;
  subcollection: string;
  recordType: string;
  payload: T;
  status?: string;
  userEmail?: string | null;
  authUser: User;
  customId?: string;
  extraAccessEmails?: string[];
  auditAction?: string;
  actorName?: string;
}): Promise<SchoolEntityDoc<T>> {
  const id = params.customId || makeId(params.recordType.slice(0, 3));
  const schoolEmails = await getSchoolAccessEmails(params.schoolId);
  const accessEmails = buildAccessEmails(
    [...schoolEmails, ...(params.extraAccessEmails || []), params.userEmail || ''],
    params.authUser.email,
  );
  const record: SchoolEntityDoc<T> = {
    id,
    schoolId: params.schoolId,
    recordType: params.recordType,
    status: params.status || 'ACTIVE',
    userEmail: params.userEmail ? normalizeEmail(params.userEmail) : null,
    accessEmails,
    payload: cleanPayload(params.payload),
    createdByUid: params.authUser.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'schools', params.schoolId, params.subcollection, id), record);

    if (params.auditAction) {
      const audId = makeId('aud');
      batch.set(doc(db, 'schools', params.schoolId, 'school_audit_logs', audId), {
        id: audId,
        schoolId: params.schoolId,
        recordType: 'audit',
        status: 'RECORDED',
        userEmail: normalizeEmail(params.authUser.email || ''),
        accessEmails,
        payload: {
          actorUid: params.authUser.uid,
          actorName: params.actorName || params.authUser.displayName || params.authUser.email || 'User',
          action: params.auditAction,
          entityType: params.subcollection,
          entityId: id,
          summary: params.payload?.name || params.payload?.title || id,
        },
        createdByUid: params.authUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
    return {
      ...record,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `schools/${params.schoolId}/${params.subcollection}/${id}`);
  }
}

export async function updateSchoolRecord<T extends Record<string, any>>(params: {
  schoolId: string;
  subcollection: string;
  docId: string;
  payloadPatch?: Partial<T>;
  fullPayload?: T;
  status?: string;
  userEmail?: string | null;
  extraAccessEmails?: string[];
  authUser: User;
  auditAction?: string;
  actorName?: string;
}): Promise<void> {
  const ref = doc(db, 'schools', params.schoolId, params.subcollection, params.docId);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      throw new Error(`Record ${params.docId} not found in ${params.subcollection}.`);
    }
    const current = snap.data() as SchoolEntityDoc<T>;
    if (current.schoolId !== params.schoolId) {
      throw new Error('Cross-school tenant violation blocked.');
    }

    const nextPayload = cleanPayload(
      params.fullPayload ?? {
        ...(current.payload || {}),
        ...(params.payloadPatch || {}),
      },
    );
    const nextAccess = buildAccessEmails(
      [...(current.accessEmails || []), ...(params.extraAccessEmails || []), params.userEmail || ''],
      params.authUser.email,
    );

    const batch = writeBatch(db);
    batch.update(ref, {
      payload: nextPayload,
      status: params.status ?? current.status ?? 'ACTIVE',
      userEmail: params.userEmail !== undefined ? (params.userEmail ? normalizeEmail(params.userEmail) : null) : current.userEmail ?? null,
      accessEmails: nextAccess,
      updatedAt: serverTimestamp(),
    });

    if (params.auditAction) {
      const audId = makeId('aud');
      batch.set(doc(db, 'schools', params.schoolId, 'school_audit_logs', audId), {
        id: audId,
        schoolId: params.schoolId,
        recordType: 'audit',
        status: 'RECORDED',
        userEmail: normalizeEmail(params.authUser.email || ''),
        accessEmails: nextAccess,
        payload: {
          actorUid: params.authUser.uid,
          actorName: params.actorName || params.authUser.displayName || params.authUser.email || 'User',
          action: params.auditAction,
          entityType: params.subcollection,
          entityId: params.docId,
        },
        createdByUid: params.authUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `schools/${params.schoolId}/${params.subcollection}/${params.docId}`);
  }
}

export async function deleteSchoolRecord(params: {
  schoolId: string;
  subcollection: string;
  docId: string;
  authUser: User;
  actorName?: string;
}): Promise<void> {
  const ref = doc(db, 'schools', params.schoolId, params.subcollection, params.docId);
  try {
    await deleteDoc(ref);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `schools/${params.schoolId}/${params.subcollection}/${params.docId}`);
  }
}

// ============================================================================
// PORTAL ACCESS RESOLVER & SUB-ACCOUNT CREDENTIAL LOGIN
// ============================================================================

export async function resolvePortalMemberships(
  authUser: User,
  portalKind: PortalKind,
): Promise<{
  schools: SchoolRecord[];
  sessions: PortalSession[];
}> {
  const email = normalizeEmail(authUser.email || '');
  const owner = isOwnerEmail(email);
  const schools = await listSchools(authUser);
  const activeSchools = schools.filter((s) => s.status === 'ACTIVE');
  const sessions: PortalSession[] = [];

  for (const school of activeSchools) {
    const membersDocs = await listSchoolSubcollection<SchoolMember>(school.id, 'members', authUser);
    const matched = membersDocs.filter((m) => {
      const payload = m.payload;
      if (!payload?.active) return false;
      const mEmail = normalizeEmail(payload.userEmail || m.userEmail || '');
      const role = payload.roleKey;
      if (portalKind === 'school') {
        const isAdminRole = role === 'school_admin' || role === 'principal' || (payload.permissions || []).includes('*');
        return owner ? isAdminRole : mEmail === email && isAdminRole;
      }
      if (portalKind === 'parent') {
        return owner ? role === 'parent' : mEmail === email && role === 'parent';
      }
      if (portalKind === 'staff') {
        return owner ? role !== 'parent' : mEmail === email && role !== 'parent';
      }
      return owner || mEmail === email;
    });

    for (const m of matched) {
      const p = m.payload;
      const deptIds = Array.isArray(p.departmentIds) && p.departmentIds.length
        ? p.departmentIds
        : p.departmentId
        ? [p.departmentId]
        : [];
      const deptNames = Array.isArray(p.departmentNames) && p.departmentNames.length
        ? p.departmentNames
        : p.departmentName
        ? [p.departmentName]
        : [];
      sessions.push({
        portal: portalKind,
        authUid: authUser.uid,
        authEmail: email,
        memberEmail: normalizeEmail(p.userEmail || ''),
        memberId: m.id,
        name: p.name,
        roleKey: p.roleKey,
        roleName: p.roleName || p.roleKey.replace(/_/g, ' '),
        schoolId: school.id,
        schoolName: school.name,
        schoolCode: school.code,
        departmentId: deptIds[0] || p.departmentId || null,
        departmentName: deptNames[0] || p.departmentName || null,
        departmentIds: deptIds,
        departmentNames: deptNames,
        assignedClassIds: Array.isArray(p.assignedClassIds) ? p.assignedClassIds : [],
        assignedClassNames: Array.isArray(p.assignedClassNames) ? p.assignedClassNames : [],
        canCreateSubordinates: Boolean(p.canCreateSubordinates),
        permissions: p.permissions || [],
        permissionMatrix: p.permissionMatrix || {},
        linkedStudentIds: p.linkedStudentIds || [],
        isPlatformOwner: owner,
        isImpersonatedSubAccount: owner && normalizeEmail(p.userEmail) !== email,
      });
    }

    // If platform owner wants to enter School Admin even if primaryAdminEmail != owner email and no owner member exists
    if (owner && portalKind === 'school' && !matched.length) {
      sessions.push({
        portal: 'school',
        authUid: authUser.uid,
        authEmail: email,
        memberEmail: email,
        memberId: `owner_${school.id}`,
        name: authUser.displayName || 'Platform Owner',
        roleKey: 'school_admin',
        roleName: 'School Admin (Platform Owner)',
        schoolId: school.id,
        schoolName: school.name,
        schoolCode: school.code,
        departmentId: null,
        departmentName: null,
        departmentIds: [],
        departmentNames: [],
        assignedClassIds: [],
        assignedClassNames: [],
        canCreateSubordinates: true,
        permissions: ['*'],
        permissionMatrix: DEFAULT_ROLE_TEMPLATES[0].matrix,
        linkedStudentIds: [],
        isPlatformOwner: true,
        isImpersonatedSubAccount: false,
      });
    }
  }

  return { schools: activeSchools, sessions };
}

export async function loginSchoolSubAccount(params: {
  authUser: User;
  schoolId: string;
  email: string;
  password: string;
  portalKind: PortalKind;
}): Promise<PortalSession> {
  const targetEmail = normalizeEmail(params.email);
  const schoolSnap = await getDoc(doc(db, 'schools', params.schoolId));
  if (!schoolSnap.exists()) {
    throw new Error('Selected school could not be found.');
  }
  const school = schoolSnap.data() as SchoolRecord;
  if (school.status !== 'ACTIVE') {
    throw new Error(`This school account is currently ${school.status.toLowerCase()}. Contact Super Admin.`);
  }

  const creds = await listSchoolSubcollection<any>(params.schoolId, 'credentials', params.authUser);
  const credDoc = creds.find((c) => normalizeEmail(c.payload?.email || c.userEmail || '') === targetEmail);
  if (!credDoc || !credDoc.payload?.active) {
    throw new Error('Invalid email or account is inactive for this school.');
  }

  const valid = await verifySecret(params.password, credDoc.payload.salt, credDoc.payload.hash);
  if (!valid) {
    throw new Error('Incorrect password. Please try again or ask your School Admin to reset credentials.');
  }

  const memberSnap = await getDoc(doc(db, 'schools', params.schoolId, 'members', credDoc.payload.memberId));
  if (!memberSnap.exists()) {
    throw new Error('Member profile missing.');
  }
  const member = (memberSnap.data() as SchoolEntityDoc<SchoolMember>).payload;
  if (!member.active) {
    throw new Error('This account has been deactivated by your School Admin.');
  }

  if (params.portalKind === 'school' && member.roleKey !== 'school_admin' && member.roleKey !== 'principal' && !member.permissions?.includes('*')) {
    throw new Error('This account does not have School Admin portal access. Sign in via Staff Portal.');
  }
  if (params.portalKind === 'parent' && member.roleKey !== 'parent') {
    throw new Error('This account is not a Parent / Guardian account.');
  }
  if (params.portalKind === 'staff' && member.roleKey === 'parent') {
    throw new Error('Parent accounts should sign in via the Parent Portal.');
  }

  const deptIds = Array.isArray(member.departmentIds) && member.departmentIds.length
    ? member.departmentIds
    : member.departmentId
    ? [member.departmentId]
    : [];
  const deptNames = Array.isArray(member.departmentNames) && member.departmentNames.length
    ? member.departmentNames
    : member.departmentName
    ? [member.departmentName]
    : [];

  return {
    portal: params.portalKind,
    authUid: params.authUser.uid,
    authEmail: normalizeEmail(params.authUser.email || ''),
    memberEmail: targetEmail,
    memberId: memberSnap.id,
    name: member.name,
    roleKey: member.roleKey,
    roleName: member.roleName || member.roleKey.replace(/_/g, ' '),
    schoolId: school.id,
    schoolName: school.name,
    schoolCode: school.code,
    departmentId: deptIds[0] || member.departmentId || null,
    departmentName: deptNames[0] || member.departmentName || null,
    departmentIds: deptIds,
    departmentNames: deptNames,
    assignedClassIds: Array.isArray(member.assignedClassIds) ? member.assignedClassIds : [],
    assignedClassNames: Array.isArray(member.assignedClassNames) ? member.assignedClassNames : [],
    canCreateSubordinates: Boolean(member.canCreateSubordinates),
    permissions: member.permissions || [],
    permissionMatrix: member.permissionMatrix || {},
    linkedStudentIds: member.linkedStudentIds || [],
    isPlatformOwner: isOwnerEmail(params.authUser.email),
    isImpersonatedSubAccount: true,
  };
}

// ============================================================================
// MEMBER + CREDENTIAL PROVISIONING & ACCESS UPDATES
// ============================================================================

export async function provisionSchoolMember(params: {
  schoolId: string;
  authUser: User;
  name: string;
  email: string;
  phone?: string;
  password: string;
  roleKey: string;
  roleName: string;
  departmentId?: string | null;
  departmentName?: string | null;
  departmentIds?: string[];
  departmentNames?: string[];
  assignedClassIds?: string[];
  assignedClassNames?: string[];
  managerId?: string | null;
  managerName?: string | null;
  canCreateSubordinates?: boolean;
  permissions: string[];
  permissionMatrix: ModulePermissionMap;
  linkedStudentIds?: string[];
  actorName?: string;
}): Promise<SchoolMember> {
  const memberEmail = normalizeEmail(params.email);
  const memberId = makeId('mem');
  const credId = makeId('crd');
  const schoolRef = doc(db, 'schools', params.schoolId);
  const schoolSnap = await getDoc(schoolRef);
  if (!schoolSnap.exists()) throw new Error('School not found');
  const school = schoolSnap.data() as SchoolRecord;
  const currentSchoolEmails = Array.isArray(school.accessEmails) ? school.accessEmails : [];
  const nextSchoolEmails = buildAccessEmails(currentSchoolEmails, memberEmail);

  // Prevent duplicate member/staff emails inside the same school
  const existingMembers = await listSchoolSubcollection<SchoolMember>(params.schoolId, 'members', params.authUser);
  const duplicate = existingMembers.find(
    (m) => normalizeEmail(m.payload?.userEmail || m.userEmail || '') === memberEmail,
  );
  if (duplicate) {
    throw new Error(`An account with email "${memberEmail}" already exists in this school (${duplicate.payload?.name || duplicate.id}). Edit the existing account or reset its password.`);
  }

  const deptIds = params.departmentIds?.length
    ? params.departmentIds
    : params.departmentId
    ? [params.departmentId]
    : [];
  const deptNames = params.departmentNames?.length
    ? params.departmentNames
    : params.departmentName
    ? [params.departmentName]
    : [];

  const { salt, hash } = await hashSecret(params.password);
  const payload: SchoolMember = cleanPayload({
    id: memberId,
    schoolId: params.schoolId,
    userEmail: memberEmail,
    name: params.name.trim(),
    phone: (params.phone || '').trim(),
    roleKey: params.roleKey,
    roleName: params.roleName,
    departmentId: deptIds[0] || params.departmentId || null,
    departmentName: deptNames[0] || params.departmentName || null,
    departmentIds: deptIds,
    departmentNames: deptNames,
    assignedClassIds: params.assignedClassIds || [],
    assignedClassNames: params.assignedClassNames || [],
    managerId: params.managerId || null,
    managerName: params.managerName || null,
    canCreateSubordinates: Boolean(params.canCreateSubordinates),
    permissions: params.permissions,
    permissionMatrix: params.permissionMatrix,
    active: true,
    linkedStudentIds: params.linkedStudentIds || [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });

  try {
    const batch = writeBatch(db);
    // Keep school accessEmails updated so member can query subcollections
    if (nextSchoolEmails.length <= 100 && !currentSchoolEmails.includes(memberEmail)) {
      batch.update(schoolRef, { accessEmails: nextSchoolEmails, updatedAt: serverTimestamp() });
    }

    batch.set(doc(db, 'schools', params.schoolId, 'members', memberId), {
      id: memberId,
      schoolId: params.schoolId,
      recordType: 'member',
      status: 'ACTIVE',
      userEmail: memberEmail,
      accessEmails: nextSchoolEmails,
      payload,
      createdByUid: params.authUser.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'schools', params.schoolId, 'credentials', credId), {
      id: credId,
      schoolId: params.schoolId,
      recordType: 'credential',
      status: 'ACTIVE',
      userEmail: memberEmail,
      accessEmails: nextSchoolEmails,
      payload: {
        email: memberEmail,
        salt,
        hash,
        roleKey: params.roleKey,
        memberId,
        name: params.name.trim(),
        active: true,
      },
      createdByUid: params.authUser.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const audId = makeId('aud');
    batch.set(doc(db, 'schools', params.schoolId, 'school_audit_logs', audId), {
      id: audId,
      schoolId: params.schoolId,
      recordType: 'audit',
      status: 'RECORDED',
      userEmail: normalizeEmail(params.authUser.email || ''),
      accessEmails: nextSchoolEmails,
      payload: {
        actorUid: params.authUser.uid,
        actorName: params.actorName || params.authUser.email || 'Admin',
        action: 'MEMBER_CREATED',
        entityType: 'members',
        entityId: memberId,
        summary: `${params.name} (${params.roleName})`,
      },
      createdByUid: params.authUser.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
    return payload;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `schools/${params.schoolId}/members/${memberId}`);
  }
}

export async function resetMemberCredentials(params: {
  schoolId: string;
  authUser: User;
  memberId: string;
  memberEmail: string;
  newPassword: string;
  actorName?: string;
}): Promise<void> {
  const creds = await listSchoolSubcollection<any>(params.schoolId, 'credentials', params.authUser);
  const match = creds.find((c) => c.payload?.memberId === params.memberId || normalizeEmail(c.payload?.email || '') === normalizeEmail(params.memberEmail));
  const { salt, hash } = await hashSecret(params.newPassword);

  if (match) {
    await updateSchoolRecord({
      schoolId: params.schoolId,
      subcollection: 'credentials',
      docId: match.id,
      payloadPatch: { salt, hash, active: true },
      authUser: params.authUser,
      auditAction: 'CREDENTIALS_RESET',
      actorName: params.actorName,
    });
  } else {
    await createSchoolRecord({
      schoolId: params.schoolId,
      subcollection: 'credentials',
      recordType: 'credential',
      userEmail: params.memberEmail,
      payload: {
        email: normalizeEmail(params.memberEmail),
        salt,
        hash,
        roleKey: 'staff',
        memberId: params.memberId,
        active: true,
      },
      authUser: params.authUser,
      auditAction: 'CREDENTIALS_RESET',
      actorName: params.actorName,
    });
  }
}

// ============================================================================
// REAL SCHOOL DASHBOARD ANALYTICS & CASHFLOW (ZERO FAKE DATA)
// ============================================================================

export async function computeSchoolDashboard(schoolId: string, authUser: User) {
  const [
    students,
    staff,
    classes,
    departments,
    attendance,
    staffAttendance,
    fees,
    ledger,
    approvals,
    overtime,
    leaves,
    refunds,
    buses,
    transportAssignments,
    transportMaintenance,
    hostelRooms,
    hostelAllocations,
    messPurchases,
    libraryBooks,
    libraryLoans,
    inventory,
    salaryRuns,
    fundExpenses,
    tasks,
    exams,
    examResults,
    documents,
    audits,
  ] = await Promise.all([
    listSchoolSubcollection(schoolId, 'students', authUser),
    listSchoolSubcollection(schoolId, 'staff', authUser),
    listSchoolSubcollection(schoolId, 'classes', authUser),
    listSchoolSubcollection(schoolId, 'departments', authUser),
    listSchoolSubcollection(schoolId, 'attendance', authUser),
    listSchoolSubcollection(schoolId, 'staff_attendance', authUser),
    listSchoolSubcollection(schoolId, 'fees', authUser),
    listSchoolSubcollection(schoolId, 'ledger_entries', authUser),
    listSchoolSubcollection(schoolId, 'approvals', authUser),
    listSchoolSubcollection(schoolId, 'overtime_entries', authUser),
    listSchoolSubcollection(schoolId, 'leave_requests', authUser),
    listSchoolSubcollection(schoolId, 'fee_refunds', authUser),
    listSchoolSubcollection(schoolId, 'buses', authUser),
    listSchoolSubcollection(schoolId, 'transport_assignments', authUser),
    listSchoolSubcollection(schoolId, 'transport_maintenance', authUser),
    listSchoolSubcollection(schoolId, 'hostel_rooms', authUser),
    listSchoolSubcollection(schoolId, 'hostel_allocations', authUser),
    listSchoolSubcollection(schoolId, 'mess_purchases', authUser),
    listSchoolSubcollection(schoolId, 'library_books', authUser),
    listSchoolSubcollection(schoolId, 'library_loans', authUser),
    listSchoolSubcollection(schoolId, 'inventory_items', authUser),
    listSchoolSubcollection(schoolId, 'salary_runs', authUser),
    listSchoolSubcollection(schoolId, 'fund_expenses', authUser),
    listSchoolSubcollection(schoolId, 'tasks', authUser),
    listSchoolSubcollection(schoolId, 'exams', authUser),
    listSchoolSubcollection(schoolId, 'exam_results', authUser),
    listSchoolSubcollection(schoolId, 'documents', authUser),
    listSchoolSubcollection(schoolId, 'school_audit_logs', authUser),
  ]);

  const activeStudents = students.filter((s) => s.status !== 'ARCHIVED' && s.status !== 'TRANSFERRED');
  const activeStaff = staff.filter((s) => s.status === 'ACTIVE');
  const teachers = activeStaff.filter((s) => String(s.payload?.roleKey || s.payload?.category || '').toLowerCase().includes('teacher') || s.payload?.isTeacher);

  const today = new Date().toISOString().slice(0, 10);
  const todayAtt = attendance.filter((a) => a.payload?.date === today);
  const presentToday = todayAtt.filter((a) => a.payload?.status === 'present').length;
  const absentToday = todayAtt.filter((a) => a.payload?.status === 'absent').length;
  const lateToday = todayAtt.filter((a) => a.payload?.status === 'late').length;

  const todayStaffAtt = staffAttendance.filter((a) => a.payload?.date === today);
  const staffPresent = todayStaffAtt.filter((a) => a.payload?.status === 'present').length;
  const staffAbsent = todayStaffAtt.filter((a) => a.payload?.status === 'absent').length;
  const staffLate = todayStaffAtt.filter((a) => a.payload?.status === 'late').length;

  const feesCollected = fees.reduce((sum, f) => sum + Number(f.payload?.paidAmount || 0), 0);
  const totalFeesBilled = fees.reduce((sum, f) => sum + Number(f.payload?.amount || 0), 0);
  const pendingFees = Math.max(0, totalFeesBilled - feesCollected);

  const incomeTotal = ledger
    .filter((l) => l.payload?.entryType === 'INCOME')
    .reduce((sum, l) => sum + Number(l.payload?.amount || 0), 0);
  const ledgerExpenseTotal = ledger
    .filter((l) => l.payload?.entryType === 'EXPENSE')
    .reduce((sum, l) => sum + Number(l.payload?.amount || 0), 0);

  const transportSpend = transportMaintenance.reduce((sum, m) => sum + Number(m.payload?.cost || 0), 0);
  const messSpend = messPurchases.reduce((sum, m) => sum + Number(m.payload?.amount || 0), 0);
  const fundDisbursed = fundExpenses.reduce((sum, e) => sum + Number(e.payload?.amount || 0), 0);
  const payrollDisbursed = salaryRuns
    .filter((r) => r.status === 'PAID' || r.status === 'APPROVED')
    .reduce((sum, r) => sum + Number(r.payload?.totalNet || 0), 0);
  const libraryFines = libraryLoans.reduce((sum, l) => sum + Number(l.payload?.fineAmount ?? l.payload?.fine ?? 0), 0);

  const totalMoneyIn = (incomeTotal > 0 ? Math.max(feesCollected, incomeTotal) : feesCollected) + libraryFines;
  const totalMoneyOut = Math.max(ledgerExpenseTotal, payrollDisbursed + fundDisbursed + transportSpend + messSpend);

  const pendingApprovalCount =
    approvals.filter((a) => a.status === 'PENDING').length +
    overtime.filter((o) => o.status === 'PENDING').length +
    leaves.filter((l) => l.status === 'PENDING').length +
    refunds.filter((r) => r.status === 'PENDING').length;

  // Staff distribution by department (supports multi-department assignment)
  const deptCounts = new Map<string, number>();
  for (const s of activeStaff) {
    const names: string[] = Array.isArray(s.payload?.departmentNames) && s.payload.departmentNames.length
      ? s.payload.departmentNames
      : [s.payload?.departmentName || 'General'];
    for (const dName of names) {
      deptCounts.set(dName || 'General', (deptCounts.get(dName || 'General') || 0) + 1);
    }
  }
  const staffByDepartment = Array.from(deptCounts.entries()).map(([department, count]) => ({
    department,
    count,
  }));

  // Academic performance per exam
  const academicPerformance = exams.map((ex) => {
    const res = examResults.filter((r) => r.payload?.examId === ex.id);
    const pct = res.length
      ? Math.round(
          res.reduce((acc, r) => {
            const max = Number(r.payload?.maxMarks || 100);
            return acc + (max > 0 ? (Number(r.payload?.marksObtained || 0) / max) * 100 : 0);
          }, 0) / res.length,
        )
      : 0;
    return {
      id: ex.id,
      name: ex.payload?.name || 'Exam',
      studentsAssessed: res.length,
      averagePercentage: pct,
    };
  });

  // Monthly cashflow for last 12 months
  const monthBuckets = new Map<string, { monthKey: string; label: string; income: number; expenses: number }>();
  const now = new Date();
  for (let i = 11; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const label = d.toLocaleDateString('en-US', { month: 'short' });
    monthBuckets.set(key, { monthKey: key, label, income: 0, expenses: 0 });
  }
  for (const entry of ledger) {
    const dateStr = String(entry.payload?.entryDate || tsToIso(entry.createdAt)).slice(0, 7);
    const bucket = monthBuckets.get(dateStr);
    if (!bucket) continue;
    if (entry.payload?.entryType === 'INCOME') bucket.income += Number(entry.payload?.amount || 0);
    if (entry.payload?.entryType === 'EXPENSE') bucket.expenses += Number(entry.payload?.amount || 0);
  }

  const activeBuses = buses.filter((b) => b.status === 'ACTIVE').length;
  const activeRooms = hostelRooms.filter((r) => r.status === 'ACTIVE');
  const bedCapacity = activeRooms.reduce((s, r) => s + Number(r.payload?.capacity || 0), 0);
  const occupiedBeds = hostelAllocations.filter((a) => a.status === 'ACTIVE').length;
  const lowStockItems = inventory.filter((item) => Number(item.payload?.currentStock || 0) <= Number(item.payload?.minStock || 5));

  const doneTasks = tasks.filter((t) => t.status === 'COMPLETED').length;
  const overdueTasks = tasks.filter((t) => t.status !== 'COMPLETED' && t.payload?.dueDate && t.payload.dueDate < today).length;

  return {
    studentsCount: activeStudents.length,
    staffCount: activeStaff.length,
    teachersCount: teachers.length,
    classesCount: classes.length,
    departmentsCount: departments.filter((d) => d.status === 'ACTIVE').length,
    departments: departments.filter((d) => d.status === 'ACTIVE'),
    attendance: {
      marked: todayAtt.length > 0,
      totalMarked: todayAtt.length,
      present: presentToday,
      absent: absentToday,
      late: lateToday,
      rate: todayAtt.length ? Math.round(((presentToday + lateToday) / todayAtt.length) * 100) : null,
    },
    staffAttendance: {
      present: staffPresent,
      absent: staffAbsent,
      late: staffLate,
    },
    feesCollected: totalMoneyIn,
    pendingFees,
    expenses: totalMoneyOut,
    financeBreakdown: {
      totalMoneyIn,
      totalMoneyOut,
      netSurplus: totalMoneyIn - totalMoneyOut,
      payrollDisbursed,
      transportSpend,
      messSpend,
      fundDisbursed,
      libraryFines,
    },
    pendingApprovals: pendingApprovalCount,
    staffByDepartment,
    academicPerformance,
    cashflowSeries: Array.from(monthBuckets.values()),
    transport: {
      activeBuses,
      totalBuses: buses.length,
      assignedStudents: transportAssignments.filter((t) => t.status === 'ACTIVE').length,
      maintenanceSpend: transportSpend,
    },
    hostel: {
      activeRooms: activeRooms.length,
      occupiedBeds,
      bedCapacity,
      messSpend,
    },
    library: {
      totalBooks: libraryBooks.length,
      activeLoans: libraryLoans.filter((l) => l.status === 'ISSUED').length,
      fines: libraryFines,
    },
    inventory: {
      totalItems: inventory.length,
      lowStockCount: lowStockItems.length,
    },
    tasks: {
      total: tasks.length,
      completed: doneTasks,
      overdue: overdueTasks,
      rate: tasks.length ? Math.round((doneTasks / tasks.length) * 100) : 0,
    },
    recentDocuments: documents.slice(0, 5),
    recentAudits: audits.slice(0, 8),
    pendingAlertItems: [
      ...overtime.filter((o) => o.status === 'PENDING').map((o) => ({ id: o.id, kind: 'Overtime', label: `${o.payload?.staffName || 'Staff'} · ${o.payload?.hours || 0}h`, createdAt: tsToIso(o.createdAt) })),
      ...leaves.filter((l) => l.status === 'PENDING').map((l) => ({ id: l.id, kind: 'Leave', label: `${l.payload?.staffName || 'Staff'} · ${l.payload?.fromDate}`, createdAt: tsToIso(l.createdAt) })),
      ...refunds.filter((r) => r.status === 'PENDING').map((r) => ({ id: r.id, kind: 'Fee Refund', label: `${r.payload?.studentName || 'Student'} · ₹${r.payload?.amount || 0}`, createdAt: tsToIso(r.createdAt) })),
    ].slice(0, 6),
  };
}

// ============================================================================
// SUPER ADMIN REAL SCHOOL DEEP INSPECTION (PRESERVES SCHOOL PROFILE TABS)
// ============================================================================

export async function getSchoolOverviewCounts(schoolId: string, authUser: User) {
  const summary = await computeSchoolDashboard(schoolId, authUser);
  const [students, staff, fees, transport, hostel, expenses, documents] = await Promise.all([
    listSchoolSubcollection(schoolId, 'students', authUser),
    listSchoolSubcollection(schoolId, 'staff', authUser),
    listSchoolSubcollection(schoolId, 'fees', authUser),
    listSchoolSubcollection(schoolId, 'buses', authUser),
    listSchoolSubcollection(schoolId, 'hostel_rooms', authUser),
    listSchoolSubcollection(schoolId, 'fund_expenses', authUser),
    listSchoolSubcollection(schoolId, 'documents', authUser),
  ]);
  return {
    summary,
    students,
    staff,
    fees,
    transport,
    hostel,
    expenses,
    documents,
  };
}

// ============================================================================
// SCHOOL MODULE ACCESS GOVERNANCE (SUBSCRIPTION PLAN + SCHOOL OVERRIDE)
// ============================================================================

const ALL_SCHOOL_MODULE_KEYS = [...ERP_MODULES.map((m) => m.key), 'parent'];

export async function getSchoolModuleConfig(
  school: Pick<SchoolRecord, 'id' | 'planName'>,
  authUser: User,
): Promise<{
  planAllowed: string[];
  enabledModules: string[];
  hasExplicitSettings: boolean;
}> {
  let planAllowed = [...ALL_SCHOOL_MODULE_KEYS];
  try {
    const plans = await listSubscriptionPlans(authUser);
    const matched = plans.find(
      (p) => p.name.trim().toLowerCase() === String(school.planName || '').trim().toLowerCase(),
    );
    if (matched) {
      if (matched.moduleAccess.includes('*')) {
        planAllowed = [...ALL_SCHOOL_MODULE_KEYS];
      } else {
        planAllowed = Array.from(
          new Set([
            'dashboard',
            'staff',
            'departments',
            'roles',
            'leave_hr',
            'documents',
            'imports',
            'custom_fields',
            'audit',
            'expenses',
            'reconciliation',
            ...(matched.moduleAccess || []),
          ]),
        );
      }
    }
  } catch {
    planAllowed = [...ALL_SCHOOL_MODULE_KEYS];
  }

  let enabledModules = [...planAllowed];
  let hasExplicitSettings = false;
  try {
    const settingsSnap = await getDoc(doc(db, 'schools', school.id, 'school_settings', 'modules'));
    if (settingsSnap.exists()) {
      const data = settingsSnap.data() as SchoolEntityDoc<{ enabledModules?: string[] }>;
      if (Array.isArray(data?.payload?.enabledModules)) {
        hasExplicitSettings = true;
        enabledModules = data.payload.enabledModules.filter((k) => planAllowed.includes(k));
      }
    }
  } catch {
    // fallback to planAllowed if subcollection hasn't been initialized
  }

  return { planAllowed, enabledModules, hasExplicitSettings };
}

export async function saveSchoolModuleConfig(
  schoolId: string,
  authUser: User,
  enabledModules: string[],
  actorName?: string,
): Promise<void> {
  const ref = doc(db, 'schools', schoolId, 'school_settings', 'modules');
  const existing = await getDoc(ref);
  if (existing.exists()) {
    await updateSchoolRecord({
      schoolId,
      subcollection: 'school_settings',
      docId: 'modules',
      payloadPatch: { enabledModules: Array.from(new Set(enabledModules)) },
      authUser,
      auditAction: 'MODULE_ACCESS_UPDATED',
      actorName,
    });
  } else {
    await createSchoolRecord({
      schoolId,
      subcollection: 'school_settings',
      recordType: 'school_setting',
      customId: 'modules',
      payload: { enabledModules: Array.from(new Set(enabledModules)) },
      authUser,
      auditAction: 'MODULE_ACCESS_UPDATED',
      actorName,
    });
  }
}

