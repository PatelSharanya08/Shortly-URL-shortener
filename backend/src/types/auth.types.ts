export interface RegisterRequestBody {
  name: string;
  email: string;
  password: string;
}

export interface LoginRequestBody {
  email: string;
  password: string;
}

export interface JwtPayload {
  userId: string;
  email: string;
}

export interface AuthUser {
  name: string;
  id: string; // UUID
  email: string;
  createdAt: Date;
}

// Augment Express's Request so authenticate.ts can attach the verified user id
// and every downstream handler gets it typed, instead of `(req as any).userId`.
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      userId?: string;
    }
  }
}