import { RequestHandler } from 'express';
import { z } from 'zod';
import { BusinessError, one } from '../modules/business/store';

// The two URL shapes select a tenant differently but enforce the same role policy.
export const authorizeWorkspace: RequestHandler = async (req, res, next) => {
  const workspace = z.uuid().parse(req.params.workspaceId ?? req.header('X-Workspace-Id'));
  const member = await one(
    'SELECT role FROM workspace_members WHERE workspace_id=$1 AND user_id=$2',
    [workspace, req.userId],
  );
  if (!['GET', 'HEAD'].includes(req.method) && member.role === 'viewer')
    throw new BusinessError(403, 'Write access required');
  res.locals.w = workspace;
  res.locals.role = member.role;
  next();
};
