export type UserRole = 'root_admin' | 'admin' | 'operator';

export interface AllowedUser {
  email: string;
  role: 'admin' | 'operator';
  active: boolean;
  addedBy: string;
  addedAt: number;
  note?: string;
}

export type ProspectStatus =
  | 'gerado'
  | 'enviado'
  | 'visualizado'
  | 'aprovado'
  | 'expirado';

export interface ProspectPreview {
  id: string;
  token: string;
  businessName: string;
  niche: string;
  city: string;
  phone?: string;
  currentWebsite?: string;
  objective?: string;
  styleTone?: string;
  htmlContent: string;
  pitchWhatsApp: string;
  pitchEmail: string;
  auditSummary: string[];
  status: ProspectStatus;
  createdByEmail: string;
  createdByName: string;
  createdAt: number;
  durationMinutes: number;
  expiresAt: number;
  revoked?: boolean;
  viewCount: number;
  lastViewedAt?: number;
  clientApprovedAt?: number;
  clientFeedback?: string;
  temporary?: boolean;
}

export type HistoryEventType =
  | 'preview_created'
  | 'link_copied'
  | 'client_viewed'
  | 'timer_extended'
  | 'preview_revoked'
  | 'client_approved'
  | 'renewal_requested'
  | 'status_updated';

export interface ProspectHistoryEvent {
  id: string;
  prospectId: string;
  token: string;
  businessName: string;
  type: HistoryEventType;
  description: string;
  actorEmail: string;
  timestamp: number;
}

export interface AuthSession {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  role: UserRole;
  authorized: boolean;
  idToken: string;
}
