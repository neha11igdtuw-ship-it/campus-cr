import type { Request, Response, NextFunction } from 'express';

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export type Role = 'student' | 'cr' | 'faculty' | 'dean';
export type User = { id: number; name: string; email: string; role: Role; section_id: number | null; status: 'pending' | 'active' | 'rejected' };

declare global {
  namespace Express {
    interface Request { user: User }
  }
}

export const requireRole = (...roles: Role[]) => (req: Request, _res: Response, next: NextFunction) => {
  if (!roles.includes(req.user.role)) throw new HttpError(403, 'You do not have access to this action');
  next();
};
