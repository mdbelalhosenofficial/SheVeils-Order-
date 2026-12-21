import type {
  AppSettings,
  Order,
  PositionPresetId,
  StaffAccessProfile,
  StaffMember,
  StaffPermissions,
} from '@/types';

const LOCAL_PROFILES_KEY = 'sheveils_staff_profiles_v2';

export type PermissionKey = keyof StaffPermissions;

export interface PermissionDefinition {
  key: PermissionKey;
  group: 'view' | 'edit';
  labelBn: string;
  labelEn: string;
  hintBn: string;
  hintEn: string;
}

export interface PositionPresetDefinition {
  id: PositionPresetId;
  labelBn: string;
  labelEn: string;
  shortLabelBn: string;
  badgeClass: string;
  rank: number;
  permissions: StaffPermissions;
}

export const ALL_PERMISSIONS_TRUE: StaffPermissions = {
  view_all_orders: true,
  view_analytics: true,
  view_team_sales: true,
  view_profit_loss: true,
  view_customer_phone: true,
  export_print_orders: true,
  create_orders: true,
  edit_own_orders: true,
  edit_all_orders: true,
  change_order_status: true,
  edit_order_payment: true,
  delete_orders: true,
  manage_messages: true,
  manage_products: true,
  manage_expenses: true,
  manage_team_duty: true,
};

export const PERMISSION_DEFINITIONS: PermissionDefinition[] = [
  // View capabilities
  {
    key: 'view_all_orders',
    group: 'view',
    labelBn: 'সবার অর্ডার দেখা',
    labelEn: 'View All Team Orders',
    hintBn: 'নিজের পাশাপাশি টিমের অন্যদের সব অর্ডার দেখতে পারবে',
    hintEn: 'See orders created by all team members',
  },
  {
    key: 'view_analytics',
    group: 'view',
    labelBn: 'অ্যানালিটিক্স পেজ দেখা',
    labelEn: 'View Analytics',
    hintBn: 'সেলস রিপোর্ট, ডেইলি চার্ট ও অ্যাড গাইড দেখতে পারবে',
    hintEn: 'Access sales summary, daily charts, and ad guide',
  },
  {
    key: 'view_team_sales',
    group: 'view',
    labelBn: 'টিমের সেলস তুলনা দেখা',
    labelEn: 'View Team Sales Breakdown',
    hintBn: 'অন্য মডারেটরদের অর্ডার ও সেলস সংখ্যা দেখতে পারবে',
    hintEn: 'View staff-by-staff sales breakdown',
  },
  {
    key: 'view_profit_loss',
    group: 'view',
    labelBn: 'লাভ-ক্ষতি ও খরচ দেখা',
    labelEn: 'View Profit & Costs',
    hintBn: 'প্রোডাক্ট কস্ট, নেট প্রফিট ও অপারেটিং খরচ দেখতে পারবে',
    hintEn: 'View COGS, expenses, and net profit metrics',
  },
  {
    key: 'view_customer_phone',
    group: 'view',
    labelBn: 'কাস্টমারের পুরো ফোন নম্বর দেখা',
    labelEn: 'View Full Phone Number',
    hintBn: 'অফ করলে নম্বর মাস্ক করা থাকবে এবং কল/কপি বন্ধ থাকবে',
    hintEn: 'Disable to mask phone numbers and hide call/copy',
  },
  {
    key: 'export_print_orders',
    group: 'view',
    labelBn: 'এক্সেল এক্সপোর্ট ও প্রিন্ট করা',
    labelEn: 'Export & Print Orders',
    hintBn: 'অর্ডার শীট এক্সেল ডাউনলোড ও রিসিপ্ট প্রিন্ট করতে পারবে',
    hintEn: 'Export Excel sheets and print order receipts',
  },
  // Edit & control capabilities
  {
    key: 'create_orders',
    group: 'edit',
    labelBn: 'নতুন অর্ডার তৈরি করা',
    labelEn: 'Create New Orders',
    hintBn: 'নতুন অর্ডার ফর্ম ব্যবহার করে অর্ডার এন্ট্রি করতে পারবে',
    hintEn: 'Create new orders from the entry form',
  },
  {
    key: 'edit_own_orders',
    group: 'edit',
    labelBn: 'নিজের অর্ডার এডিট করা',
    labelEn: 'Edit Own Orders',
    hintBn: 'নিজের তৈরি করা অর্ডারের তথ্য ও আইটেম বদলাতে পারবে',
    hintEn: 'Edit details and items of self-created orders',
  },
  {
    key: 'edit_all_orders',
    group: 'edit',
    labelBn: 'অন্যের অর্ডার এডিট করা',
    labelEn: 'Edit Team Orders',
    hintBn: 'টিমের যেকোনো সদস্যের অর্ডার এডিট করতে পারবে',
    hintEn: 'Edit orders created by any team member',
  },
  {
    key: 'change_order_status',
    group: 'edit',
    labelBn: 'অর্ডার স্ট্যাটাস পরিবর্তন',
    labelEn: 'Change Order Status',
    hintBn: 'কনফার্মড, শিপড, ডেলিভার্ড বা ক্যান্সেল স্ট্যাটাস বদলাতে পারবে',
    hintEn: 'Update order lifecycle status',
  },
  {
    key: 'edit_order_payment',
    group: 'edit',
    labelBn: 'পেমেন্ট ও COD সেটেল করা',
    labelEn: 'Settle Payment & Advance',
    hintBn: 'অ্যাডভান্স অ্যামাউন্ট ও COD পেমেন্ট সেটেল করতে পারবে',
    hintEn: 'Edit advance amounts and settle COD payments',
  },
  {
    key: 'delete_orders',
    group: 'edit',
    labelBn: 'অর্ডার ডিলিট করা',
    labelEn: 'Delete Orders',
    hintBn: 'ভুল অর্ডার সফট-ডিলিট করতে পারবে',
    hintEn: 'Soft-delete orders',
  },
  {
    key: 'manage_messages',
    group: 'edit',
    labelBn: 'সেভড মেসেজ এডিট করা',
    labelEn: 'Manage Quick Replies',
    hintBn: 'মেসেজ টেমপ্লেট যোগ, এডিট ও ডিলিট করতে পারবে',
    hintEn: 'Add, edit, reorder, and delete saved replies',
  },
  {
    key: 'manage_products',
    group: 'edit',
    labelBn: 'প্রোডাক্ট ও সাইজ ম্যানেজ',
    labelEn: 'Manage Products & Sizes',
    hintBn: 'নতুন প্রোডাক্ট, দাম, ছবি ও সাইজ পরিবর্তন করতে পারবে',
    hintEn: 'Edit product catalog, pricing, variants, and sizes',
  },
  {
    key: 'manage_expenses',
    group: 'edit',
    labelBn: 'খরচ, অ্যাড ও বেতন সেটিংস',
    labelEn: 'Manage Expenses & Ad Spend',
    hintBn: 'দৈনিক অ্যাড খরচ, কর্মচারী বেতন ও প্রোডাক্ট কস্ট বদলাতে পারবে',
    hintEn: 'Update daily ad spend, wages, and product costs',
  },
  {
    key: 'manage_team_duty',
    group: 'edit',
    labelBn: 'টিমের ডিউটি রুটিন সাজানো',
    labelEn: 'Manage Team Duty Roster',
    hintBn: 'সহকর্মীদের ডিউটি শিফট ও স্ট্যাটাস ঠিক করতে পারবে',
    hintEn: 'Edit duty schedules for other team members',
  },
];

export const POSITION_PRESETS: Record<PositionPresetId, PositionPresetDefinition> = {
  owner: {
    id: 'owner',
    labelBn: 'ওনার / স্বত্বাধিকারী',
    labelEn: 'Owner',
    shortLabelBn: 'ওনার',
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    rank: 0,
    permissions: { ...ALL_PERMISSIONS_TRUE },
  },
  manager: {
    id: 'manager',
    labelBn: 'ম্যানেজার',
    labelEn: 'Manager',
    shortLabelBn: 'ম্যানেজার',
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
    rank: 1,
    permissions: {
      view_all_orders: true,
      view_analytics: true,
      view_team_sales: true,
      view_profit_loss: false,
      view_customer_phone: true,
      export_print_orders: true,
      create_orders: true,
      edit_own_orders: true,
      edit_all_orders: true,
      change_order_status: true,
      edit_order_payment: true,
      delete_orders: false,
      manage_messages: true,
      manage_products: true,
      manage_expenses: false,
      manage_team_duty: true,
    },
  },
  moderator: {
    id: 'moderator',
    labelBn: 'অর্ডার মডারেটর',
    labelEn: 'Order Moderator',
    shortLabelBn: 'মডারেটর',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    rank: 2,
    permissions: {
      view_all_orders: true,
      view_analytics: true,
      view_team_sales: true,
      view_profit_loss: false,
      view_customer_phone: true,
      export_print_orders: true,
      create_orders: true,
      edit_own_orders: true,
      edit_all_orders: true,
      change_order_status: true,
      edit_order_payment: true,
      delete_orders: false,
      manage_messages: true,
      manage_products: false,
      manage_expenses: false,
      manage_team_duty: false,
    },
  },
  confirmer: {
    id: 'confirmer',
    labelBn: 'কল ও কনফার্ম',
    labelEn: 'Call & Confirm',
    shortLabelBn: 'কনফার্মার',
    badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
    rank: 3,
    permissions: {
      view_all_orders: true,
      view_analytics: true,
      view_team_sales: true,
      view_profit_loss: false,
      view_customer_phone: true,
      export_print_orders: true,
      create_orders: true,
      edit_own_orders: true,
      edit_all_orders: true,
      change_order_status: true,
      edit_order_payment: true,
      delete_orders: false,
      manage_messages: true,
      manage_products: false,
      manage_expenses: false,
      manage_team_duty: false,
    },
  },
  dispatch: {
    id: 'dispatch',
    labelBn: 'প্যাকিং ও ডিসপ্যাচ',
    labelEn: 'Packing & Dispatch',
    shortLabelBn: 'ডিসপ্যাচ',
    badgeClass: 'bg-violet-50 text-violet-700 border-violet-200',
    rank: 4,
    permissions: {
      view_all_orders: true,
      view_analytics: true,
      view_team_sales: true,
      view_profit_loss: false,
      view_customer_phone: true,
      export_print_orders: true,
      create_orders: true,
      edit_own_orders: true,
      edit_all_orders: true,
      change_order_status: true,
      edit_order_payment: true,
      delete_orders: false,
      manage_messages: true,
      manage_products: false,
      manage_expenses: false,
      manage_team_duty: false,
    },
  },
  accounts: {
    id: 'accounts',
    labelBn: 'অ্যাকাউন্টস',
    labelEn: 'Accounts',
    shortLabelBn: 'অ্যাকাউন্টস',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
    rank: 5,
    permissions: {
      view_all_orders: true,
      view_analytics: true,
      view_team_sales: true,
      view_profit_loss: true,
      view_customer_phone: true,
      export_print_orders: true,
      create_orders: true,
      edit_own_orders: true,
      edit_all_orders: true,
      change_order_status: true,
      edit_order_payment: true,
      delete_orders: false,
      manage_messages: true,
      manage_products: false,
      manage_expenses: true,
      manage_team_duty: false,
    },
  },
  custom: {
    id: 'custom',
    labelBn: 'কাস্টম রোল',
    labelEn: 'Custom Role',
    shortLabelBn: 'কাস্টম',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
    rank: 6,
    permissions: {
      view_all_orders: true,
      view_analytics: true,
      view_team_sales: true,
      view_profit_loss: false,
      view_customer_phone: true,
      export_print_orders: true,
      create_orders: true,
      edit_own_orders: true,
      edit_all_orders: true,
      change_order_status: true,
      edit_order_payment: true,
      delete_orders: false,
      manage_messages: true,
      manage_products: false,
      manage_expenses: false,
      manage_team_duty: false,
    },
  },
};

export const ASSIGNABLE_PRESET_IDS: PositionPresetId[] = [
  'manager',
  'moderator',
  'confirmer',
  'dispatch',
  'accounts',
  'custom',
];

export function readLocalStaffProfiles(): Record<string, StaffAccessProfile> {
  try {
    const raw = localStorage.getItem(LOCAL_PROFILES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, StaffAccessProfile>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function writeLocalStaffProfile(staffId: string, profile: StaffAccessProfile): void {
  try {
    const current = readLocalStaffProfiles();
    current[staffId] = {
      ...profile,
      updatedAt: profile.updatedAt || new Date().toISOString(),
    };
    localStorage.setItem(LOCAL_PROFILES_KEY, JSON.stringify(current));
  } catch {
    // ignore storage errors
  }
}

export function getDefaultPermissionsForPreset(preset: PositionPresetId): StaffPermissions {
  const def = POSITION_PRESETS[preset] || POSITION_PRESETS.moderator;
  return { ...def.permissions };
}

export function normalizePermissions(
  preset: PositionPresetId,
  partial?: Partial<StaffPermissions> | null,
  isOwnerRole = false,
): StaffPermissions {
  if (isOwnerRole || preset === 'owner') {
    return { ...ALL_PERMISSIONS_TRUE };
  }
  const base = getDefaultPermissionsForPreset(preset);
  if (!partial || typeof partial !== 'object') return base;
  const result: StaffPermissions = { ...base };
  for (const def of PERMISSION_DEFINITIONS) {
    const val = partial[def.key];
    if (typeof val === 'boolean') {
      result[def.key] = val;
    }
  }
  return result;
}

export function resolveStaffProfile(
  member: Pick<StaffMember, 'id' | 'role' | 'position' | 'position_preset' | 'permissions'> | null | undefined,
  settings?: AppSettings | null,
  staffList?: StaffMember[] | null,
): {
  presetId: PositionPresetId;
  positionLabelBn: string;
  positionLabelEn: string;
  badgeClass: string;
  rank: number;
  permissions: StaffPermissions;
  isOwner: boolean;
} {
  if (!member) {
    const def = POSITION_PRESETS.moderator;
    return {
      presetId: 'moderator',
      positionLabelBn: def.labelBn,
      positionLabelEn: def.labelEn,
      badgeClass: def.badgeClass,
      rank: def.rank,
      permissions: { ...def.permissions },
      isOwner: false,
    };
  }

  const isOwner = member.role === 'owner';
  if (isOwner) {
    const def = POSITION_PRESETS.owner;
    const listMatch = staffList?.find((s) => s.id === member.id);
    const customTitle =
      member.position?.trim() ||
      listMatch?.position?.trim() ||
      settings?.company?.staff_profiles?.[member.id]?.position?.trim();
    return {
      presetId: 'owner',
      positionLabelBn: customTitle || def.labelBn,
      positionLabelEn: customTitle || def.labelEn,
      badgeClass: def.badgeClass,
      rank: def.rank,
      permissions: { ...ALL_PERMISSIONS_TRUE },
      isOwner: true,
    };
  }

  const listMatch = staffList?.find((s) => s.id === member.id);
  const settingsMirror = settings?.company?.staff_profiles?.[member.id];
  const localMirror = readLocalStaffProfiles()[member.id];

  // Prefer the newest available profile source across settings mirror / local mirror / direct staff row
  const directHasPerms =
    Boolean(member.permissions && Object.keys(member.permissions).length > 0) ||
    Boolean(listMatch?.permissions && Object.keys(listMatch.permissions).length > 0);

  const candidates: Array<{ ts: number; prof: StaffAccessProfile }> = [];
  if (localMirror) {
    candidates.push({
      ts: localMirror.updatedAt ? Date.parse(localMirror.updatedAt) || 0 : 0,
      prof: localMirror,
    });
  }
  if (settingsMirror) {
    candidates.push({
      ts: settingsMirror.updatedAt ? Date.parse(settingsMirror.updatedAt) || 1 : 1,
      prof: settingsMirror,
    });
  }
  if (directHasPerms || member.position_preset || listMatch?.position_preset || member.position || listMatch?.position) {
    candidates.push({
      ts: 2,
      prof: {
        position: listMatch?.position ?? member.position,
        position_preset: listMatch?.position_preset ?? member.position_preset,
        permissions: listMatch?.permissions ?? member.permissions,
      },
    });
  }

  candidates.sort((a, b) => b.ts - a.ts);
  const chosen = candidates[0]?.prof || {};

  const rawPreset = chosen.position_preset;
  const presetId: PositionPresetId =
    rawPreset && rawPreset in POSITION_PRESETS && rawPreset !== 'owner'
      ? rawPreset
      : 'moderator';

  const def = POSITION_PRESETS[presetId];
  const customTitle = (
    chosen.position ??
    settingsMirror?.position ??
    listMatch?.position ??
    member.position ??
    ''
  ).trim();

  const mergedPermissions = normalizePermissions(
    presetId,
    chosen.permissions ?? settingsMirror?.permissions ?? listMatch?.permissions ?? member.permissions,
    false,
  );

  return {
    presetId,
    positionLabelBn: customTitle || def.labelBn,
    positionLabelEn: customTitle || def.labelEn,
    badgeClass: def.badgeClass,
    rank: def.rank,
    permissions: mergedPermissions,
    isOwner: false,
  };
}

export function resolveCurrentPermissions(
  staff: StaffMember | null | undefined,
  staffList: StaffMember[] | undefined,
  settings: AppSettings | null | undefined,
) {
  const resolved = resolveStaffProfile(staff, settings, staffList);
  const userId = staff?.id || '';

  return {
    ...resolved,
    perms: resolved.permissions,
    canViewAllOrders: resolved.isOwner || resolved.permissions.view_all_orders,
    canEditOrder: (order?: Pick<Order, 'created_by'> | null) => {
      if (resolved.isOwner || resolved.permissions.edit_all_orders) return true;
      if (!resolved.permissions.edit_own_orders) return false;
      if (!order) return true;
      return Boolean(userId && order.created_by === userId);
    },
    canDeleteOrder: (order?: Pick<Order, 'created_by'> | null) => {
      if (resolved.isOwner) return true;
      if (!resolved.permissions.delete_orders) return false;
      if (!order) return true;
      return (
        resolved.permissions.edit_all_orders ||
        Boolean(userId && order.created_by === userId)
      );
    },
  };
}

export function maskPhoneNumber(phone: string): string {
  const clean = String(phone || '').trim();
  if (!clean) return '•••••••';
  if (clean.length <= 5) return `${clean.slice(0, 2)}•••`;
  return `${clean.slice(0, 3)}•••••${clean.slice(-2)}`;
}

export function getPositionRank(
  member: Pick<StaffMember, 'id' | 'role' | 'position' | 'position_preset' | 'permissions'>,
  settings?: AppSettings | null,
): number {
  return resolveStaffProfile(member, settings).rank;
}

const BELAL_EMAILS = new Set([
  'mdbelalhosen5432@gmail.com',
  'mdbelalhosan5432@gmail.com',
]);

/**
 * Strictly identifies Belal's owner account so private feedback/complaints
 * are routed solely to Belal (even if other co-owners exist).
 */
export function isBelalAccount(
  user?: { email?: string | null } | null,
  staff?: Pick<StaffMember, 'name' | 'role'> | null,
): boolean {
  const email = String(user?.email || '').trim().toLowerCase();
  if (email && BELAL_EMAILS.has(email)) return true;
  const name = String(staff?.name || '').trim().toLowerCase();
  return staff?.role === 'owner' && (name === 'belal' || name.startsWith('belal '));
}
