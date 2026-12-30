export type UserRole = 'owner' | 'staff' | 'member';

export type OrderSource =
  | 'messenger'
  | 'whatsapp'
  | 'instagram'
  | 'tiktok'
  | 'facebook'
  | 'phone'
  | 'other';

export type OrderStatus =
  | 'order_placed'
  | 'order_confirmed'
  | 'order_shipped'
  | 'partly_delivered'
  | 'order_delivered'
  | 'order_completed'
  | 'order_cancelled'
  | 'order_returned'
  | 'on_hold'
  | 'payment_onprocess'
  | 'payment_failed';

export type PaymentStatus = 'unpaid' | 'partial' | 'paid';

export type OrderLocation = 'inside' | 'outside';

export type DutyManualMode = 'auto' | 'on' | 'off';

export interface DutySlot {
  startTime: string; // "HH:mm" (24h Asia/Dhaka)
  endTime: string; // "HH:mm" (24h Asia/Dhaka)
  label?: string;
}

export interface DutySchedule {
  enabled: boolean;
  startTime: string; // Primary/first slot start ("HH:mm" 24h Asia/Dhaka)
  endTime: string; // Primary/first slot end ("HH:mm" 24h Asia/Dhaka)
  slots?: DutySlot[]; // Multiple split-shifts per day (1..5)
  offDays?: number[]; // 0=Sun .. 6=Sat
  manualMode: DutyManualMode;
  label?: string;
  updatedAt?: string;
}

export type PositionPresetId =
  | 'owner'
  | 'manager'
  | 'moderator'
  | 'confirmer'
  | 'dispatch'
  | 'accounts'
  | 'custom';

export interface StaffPermissions {
  // View capabilities (কে কী দেখতে পারবে)
  view_all_orders: boolean;
  view_analytics: boolean;
  view_team_sales: boolean;
  view_profit_loss: boolean;
  view_customer_phone: boolean;
  export_print_orders: boolean;
  // Edit & control capabilities (কে কী তৈরি/এডিট/নিয়ন্ত্রণ করতে পারবে)
  create_orders: boolean;
  edit_own_orders: boolean;
  edit_all_orders: boolean;
  change_order_status: boolean;
  edit_order_payment: boolean;
  delete_orders: boolean;
  manage_messages: boolean;
  manage_products: boolean;
  manage_expenses: boolean;
  manage_team_duty: boolean;
}

export interface StaffAccessProfile {
  position?: string | null;
  position_preset?: PositionPresetId | null;
  permissions?: Partial<StaffPermissions> | null;
  updatedAt?: string;
}

export interface StaffMember {
  id: string;
  name: string;
  role?: UserRole;
  email?: string | null;
  position?: string | null;
  position_preset?: PositionPresetId | null;
  permissions?: Partial<StaffPermissions> | null;
  duty_schedule?: DutySchedule | null;
  created_at?: string;
}

export interface OwnerActivityLog {
  id: string;
  category: 'team' | 'order';
  action: string;
  actor_name: string;
  target_name?: string | null;
  order_no?: number | null;
  detail?: Record<string, unknown> | null;
  created_at: string;
}

export interface Product {
  id: string;
  legacy_id?: string | null;
  name: string;
  short: string;
  price: number;
  variants: string[];
  sizes?: string[];
  image_path?: string | null;
  sort: number;
  active: boolean;
}

export interface ProductCost {
  product_id: string;
  cost: number;
}

export interface SizeOption {
  name: string;
  sort: number;
}

export interface OrderItem {
  id?: string;
  order_id?: string;
  kind: 'new' | 'return';
  product_id?: string | null;
  name: string;
  short: string;
  variant: string;
  size: string;
  qty: number;
  unit_price: number;
  subtotal: number;
  image_path?: string | null;
}

export interface Order {
  id: string;
  client_id?: string | null;
  order_no: number;
  legacy_id?: number | null;
  source: OrderSource;
  created_by?: string | null;
  created_by_name?: string;
  updated_by?: string | null;
  updated_by_name?: string;
  name: string;
  phone: string;
  phone_norm?: string;
  address: string;
  notes: string;
  receipt_link: string;
  location: OrderLocation;
  is_exchange: boolean;
  product_total: number;
  delivery_charge: number;
  is_free_delivery: boolean;
  discount: number;
  total: number;
  advance_amount: number;
  advance_method: string;
  payment_status: PaymentStatus;
  cod_collected?: number;
  original_advance?: number;
  status: OrderStatus;
  cancel_reason?: string | null;
  _wasShipped?: boolean;
  review_requested?: boolean;
  review_requested_at?: string | null;
  delivered_at?: string | null;
  created_at: string;
  updated_at: string;
  deleted_at?: string | null;
  items: OrderItem[];
  // Local optimistic/offline flags
  _optimistic?: boolean;
  _offlinePending?: boolean;
  _syncFailed?: boolean;
}

export interface OrderEvent {
  id: number;
  order_id: string;
  staff_id?: string | null;
  staff_name?: string;
  action: string;
  detail: Record<string, unknown>;
  created_at: string;
}

export type SavedMessageCategory = 'order' | 'courier' | 'offer' | 'greeting';

export interface SavedMessage {
  id: string;
  title: string;
  body: string;
  sort: number;
  category?: SavedMessageCategory | null;
  is_pinned?: boolean;
  updated_at?: string;
}

export interface QuoteTemplateConfig {
  introBn?: string;
  introEn?: string;
  prefixBn?: string;
  prefixEn?: string;
  closingBn?: string;
  closingEn?: string;
  footerBn?: string;
  footerEn?: string;
}

export interface ProductCatalogSpec {
  id: string;
  product_id?: string | null;
  sku?: string;
  name: string;
  price: string;
  sizes: string;
  colors: string;
  fabric: string;
  features: string;
  image_path?: string | null;
  variants?: string[];
}

export interface DailyNoteEntry {
  id: string;
  title: string;
  body: string;
  tag?: string;
  pinned: boolean;
  done: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TeamMessage {
  id: string;
  channel: 'group' | 'dm';
  sender_id: string;
  sender_name?: string;
  recipient_id?: string | null;
  body: string;
  created_at: string;
}

export type FeedbackType = 'bug' | 'improvement' | 'complaint';
export type FeedbackPriority = 'normal' | 'urgent';
export type FeedbackStatus = 'open' | 'in_progress' | 'resolved';

export interface AppFeedback {
  id: string;
  staff_id: string;
  staff_name: string;
  type: FeedbackType;
  priority: FeedbackPriority;
  title: string;
  description: string;
  page_path?: string | null;
  status: FeedbackStatus;
  owner_reply?: string | null;
  resolved_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface CompanySettings {
  name: string;
  address: string;
  phone: string;
  logo_path?: string;
  developer_photo_path?: string;
  product_sizes?: Record<string, string[]>;
  duty_schedules?: Record<string, DutySchedule>;
  staff_profiles?: Record<string, StaffAccessProfile>;
  quote_template?: QuoteTemplateConfig;
  product_catalog?: ProductCatalogSpec[];
  team_notepad?: string;
  team_notepad_updated_at?: string;
}

export interface DeliverySettings {
  inside: number;
  outside: number;
}

export interface AppSettings {
  id: number;
  company: CompanySettings;
  delivery: DeliverySettings;
  team_sales_visible: boolean;
}

export interface WageItem {
  id: string;
  name: string;
  monthly: number;
}

export type ExpenseCategory =
  | 'ads'
  | 'salary'
  | 'packaging'
  | 'sourcing'
  | 'delivery_loss'
  | 'office'
  | 'other';

export interface ExpenseEntry {
  id: string;
  date: string; // YYYY-MM-DD
  category: ExpenseCategory;
  amount: number;
  note: string;
  created_at: string;
}

export interface ExpenseSettings {
  adDailyUsd: number;
  usdRate: number;
  wages: WageItem[];
  entries?: ExpenseEntry[];
}

export interface OwnerSettings {
  id: number;
  expense: ExpenseSettings;
}

export interface CustomerLookupResult {
  found: boolean;
  phone_norm: string;
  name?: string;
  address?: string;
  notes?: string;
  total_orders: number;
  cancelled_orders: number;
  recent_7d_orders: Array<{
    id: string;
    order_no: number;
    source: OrderSource;
    status: OrderStatus;
    total: number;
    created_at: string;
    created_by_name: string;
  }>;
}

export interface SalesSummary {
  team_sales_visible: boolean;
  is_owner: boolean;
  totals: {
    total_orders: number;
    pending_orders: number;
    placed_orders?: number;
    confirmed_orders: number;
    shipped_orders?: number;
    partly_delivered_orders?: number;
    delivered_orders: number;
    completed_orders?: number;
    cancelled_orders: number;
    cancelled_amount?: number;
    returned_orders?: number;
    returned_amount?: number;
    on_hold_orders?: number;
    payment_onprocess_orders?: number;
    payment_failed_orders?: number;
    revenue: number;
    advance_collected: number;
    outstanding_due: number;
    inside_count: number;
    outside_count: number;
  };
  by_staff: Array<{
    staff_id: string | null;
    staff_name: string;
    total_orders: number;
    confirmed_orders: number;
    delivered_orders: number;
    cancelled_orders: number;
    cancelled_amount?: number;
    revenue: number;
  }>;
  by_product: Array<{
    name: string;
    total_qty: number;
    total_revenue: number;
    breakdown: Array<{
      variant: string;
      size: string;
      qty: number;
      revenue: number;
    }>;
  }>;
  by_source: Array<{
    source: OrderSource;
    total_orders: number;
    cancelled_orders: number;
    cancelled_amount?: number;
    revenue: number;
  }>;
  daily_series: Array<{
    day: string;
    total_orders: number;
    cancelled_orders: number;
    cancelled_amount?: number;
    revenue: number;
    inside_count: number;
    outside_count: number;
  }>;
}

export interface ProfitSummary {
  period_days: number;
  start_date: string;
  end_date: string;
  revenue: number;
  cogs: number;
  courier_cost: number;
  ad_cost: number;
  wage_cost: number;
  operating_cost: number;
  total_expense: number;
  net_income: number;
  net_profit: number;
  daily_series: Array<{
    day: string;
    revenue: number;
    cogs: number;
    courier_cost: number;
    operating_cost: number;
    net_profit: number;
  }>;
}

export interface PendingOrderPayload {
  client_id: string;
  source: OrderSource;
  name: string;
  phone: string;
  address: string;
  notes: string;
  receipt_link: string;
  location: OrderLocation;
  is_exchange: boolean;
  delivery_charge: number;
  is_free_delivery: boolean;
  discount: number;
  advance_amount: number;
  advance_method: string;
  items: Array<{
    kind: 'new' | 'return';
    product_id?: string | null;
    name: string;
    short: string;
    variant: string;
    size: string;
    qty: number;
    unit_price: number;
  }>;
  // Client-calculated display snapshot for instant optimistic card rendering
  _preview_total: number;
  _preview_product_total: number;
  _created_at: string;
  _created_by?: string | null;
  _created_by_name: string;
  _status?: OrderStatus;
  _cancel_reason?: string | null;
  _payment_status?: PaymentStatus;
  _cod_collected?: number;
  _original_advance?: number;
  _failed?: boolean;
  _error?: string;
}
