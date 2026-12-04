export type UserRole = "admin" | "hr" | "finance" | "marketing" | "tech" | "operations" | "staff" | "employee" | "customer" | "pending";

export interface UserProfile {
  uid: string;
  email: string | null;
  phone: string | null;
  displayName: string | null;

  photoURL: string | null;

  profilePhoto: string | null;

  role: UserRole;
  entityId: string | null;
  isLinked: boolean;
  mustChangePassword?: boolean;
  credentialStatus?: "temporary" | "active" | "provisioning" | null;
  passwordChangedAt?: string | null;

  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
}

export interface AuthState {
  user: UserProfile | null;
  loading: boolean;
  initialized: boolean;
}

export interface LoginCredentials {
  email: string;
  password: string;
  rememberMe?: boolean;
}

export interface CustomerLoginCredentials {
  customerId: string;
  password: string;
  rememberMe?: boolean;
}

export interface LinkCustomerCredentials {
  customerId: string;
  password: string;
}
