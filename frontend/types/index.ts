export type OrderStatus =
  | "receiving"
  | "pending"
  | "processing"
  | "completed"
  | "delivery"
  | "due";

export interface Customer {
  id: string;
  customerCode?: string | null;
  name: string;
  phone: string;
  city?: string | null;
  idProofType?: string | null;
  idProofNumber?: string | null;
  address?: string | null;
  totalDue: number;
  lastWhatsAppAlertAt?: string | Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface GoldModel {
  id: string;
  code?: string | null;
  name: string;
  karat?: string | null;
  makingChargePercent?: number;
  weightRange?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface Employee {
  id: string;
  name: string;
  role: string;
  phone?: string | null;
  joinedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface GoldRate {
  id: string;
  karat: string;
  ratePerGram: number;
  updatedAt: Date;
  createdAt: Date;
}

export interface Order {
  id: string;
  customerId: string;
  modelId?: string | null;
  employeeId?: string | null;
  karat: string;
  weightGrams: number;
  advancePaid: number;
  totalAmount: number;
  dueAmount: number;
  status: OrderStatus;
  orderDate: Date;
  deliveryDate?: Date | null;
  notes?: string | null;
  createdAt: Date;
  updatedAt: Date;
  customer?: Customer;
  model?: GoldModel | null;
  employee?: Employee | null;
}

export interface Expense {
  id: string;
  category: string;
  amount: number;
  note?: string | null;
  date: Date;
  createdBy?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ExpenseType {
  id: string;
  name: string;
  createdAt: Date;
}

export interface ApiResponse<T> {
  data?: T;
  error?: string;
  message?: string;
}

export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  page: number;
  pageSize: number;
}

export const ORDER_STATUSES: OrderStatus[] = [
  "receiving",
  "pending",
  "processing",
  "completed",
  "delivery",
  "due",
];

export const KARAT_OPTIONS = ["24K", "22K", "18K", "14K"];

export const EXPENSE_CATEGORIES = [
  "Rent",
  "Labour",
  "Utilities",
  "Raw Material",
  "Other",
];
