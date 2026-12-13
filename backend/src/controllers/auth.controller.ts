import { Request, Response, NextFunction } from 'express';
import { authService, EmailAlreadyExistsError, InvalidCredentialsError } from '../services/auth.service';
import { RegisterRequestBody, LoginRequestBody } from '../types/auth.types';

export const authController = {
  async register(
    req: Request<{}, {}, RegisterRequestBody>,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { email, password } = req.body;
      const { user, token } = await authService.register(email, password);
      res.status(201).json({ user: { id: user.id, email: user.email, createdAt: user.createdAt }, token });
    } catch (err) {
      if (err instanceof EmailAlreadyExistsError) {
        res.status(409).json({ error: 'email_already_registered', message: err.message });
        return;
      }
      // Validation errors thrown by assertValidCredentials -- 400, not 500.
      if (err instanceof Error && /Invalid email format|Password must be/.test(err.message)) {
        res.status(400).json({ error: 'validation_error', message: err.message });
        return;
      }
      next(err); // hand anything unexpected to your existing errorHandler.ts
    }
  },

  async login(
    req: Request<{}, {}, LoginRequestBody>,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { email, password } = req.body;
      const { user, token } = await authService.login(email, password);
      res.status(200).json({ user: { id: user.id, email: user.email, createdAt: user.createdAt }, token });
    } catch (err) {
      if (err instanceof InvalidCredentialsError) {
        res.status(401).json({ error: 'invalid_credentials', message: err.message });
        return;
      }
      next(err);
    }
  },
};