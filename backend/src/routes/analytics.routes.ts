import { Router } from 'express';
import { authenticate } from '../middleware/authenticate';
import { analyticsController } from '../controllers/analytics.controller';

const router = Router();

// Applied once at the router level rather than per-route -- every analytics endpoint
// requires auth, and this makes it structurally impossible to add a new route here later
// and forget to protect it.
router.use(authenticate);

router.get('/summary', analyticsController.getSummary);       // ?shortCode= optional
router.get('/timeseries', analyticsController.getTimeSeries); // ?shortCode=&interval=hour|day
router.get('/anomalies', analyticsController.getAnomalies);   // ?limit=

export default router;

