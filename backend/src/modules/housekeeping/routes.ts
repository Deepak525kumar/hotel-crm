import { Router } from 'express';
import { housekeepingController as c } from './controller.js';
import { authMiddleware } from '../../middleware/auth.js';
import { requireRole, requirePermission } from '../../middleware/permissions.js';

/**
 * Room board (ADR-076). Mounted unconditionally: managers must be able to
 * enter room lists BEFORE the cutover. FEATURE_ROOM_BOARD only tells the apps
 * which screens to show (GET /api/v1/features).
 *
 * No new permission tokens (ADR-076 §6), checked against ROLE_PERMISSIONS:
 *  - rooms:read  -- all five roles; scope is enforced in the service.
 *  - rooms:write -- admin, manager, regional_manager, worker.
 * Manager gates list `manager` AND `regional_manager` (exact-match strings).
 * The service re-checks role and scope on every call; these gates only
 * decide who reaches it.
 */
const MANAGERS = ['admin', 'manager', 'regional_manager'];

const router = Router();
router.use(authMiddleware);

// Setup (managers).
router.get('/setup/readiness', requireRole(MANAGERS), requirePermission('rooms:read'), ...c.readiness);
// The once-a-day reminder in Orla (managers): hotels with no occupancy today.
router.get('/today-prompt', requireRole(MANAGERS), requirePermission('rooms:read'), ...c.todayPrompt);
router.get('/setup', requireRole(MANAGERS), requirePermission('rooms:read'), ...c.getSetup);
router.get('/setup/seed-from-history', requireRole(MANAGERS), requirePermission('rooms:read'), ...c.seedFromHistory);
router.post('/setup/rooms', requireRole(MANAGERS), requirePermission('rooms:write'), ...c.importRooms);
router.patch('/setup/rooms/:room_id', requireRole(MANAGERS), requirePermission('rooms:write'), ...c.updateHotelRoom);

// Board (everyone, scoped).
router.get('/board', requirePermission('rooms:read'), ...c.board);

// Occupancy (managers).
router.put('/occupancy', requireRole(MANAGERS), requirePermission('rooms:write'), ...c.setOccupancy);

// Room assignment and ideal minutes (owner, 2026-12-15). Managers only;
// the service re-checks scope (assertManagerOf) on every call.
router.put('/assignments', requireRole(MANAGERS), requirePermission('rooms:write'), ...c.assignRooms);
router.post('/assignments/copy', requireRole(MANAGERS), requirePermission('rooms:write'), ...c.copyAssignments);
router.put('/setup/minutes', requireRole(MANAGERS), requirePermission('rooms:write'), ...c.setRoomMinutes);

// Cleaning (workers only, as only workers log rooms -- rooms/routes.ts).
router.post('/rooms/:room_id/start', requireRole('worker'), requirePermission('rooms:write'), ...c.startRoom);
router.post('/rooms/:room_id/cancel', requireRole('worker'), requirePermission('rooms:write'), ...c.cancelStart);
router.post('/rooms/:room_id/finish', requireRole('worker'), requirePermission('rooms:write'), ...c.finishRoom);

// Direct status: managers (any non-flow status) and workers (DND only).
router.patch('/rooms/:room_id/status', requireRole([...MANAGERS, 'worker']), requirePermission('rooms:write'), ...c.setStatus);

export default router;
