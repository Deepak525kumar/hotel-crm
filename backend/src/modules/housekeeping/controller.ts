import { Request, Response, NextFunction } from 'express';
import { housekeepingService } from './service.js';
import {
  AssignRoomsSchema,
  BoardQuerySchema,
  CopyAssignmentsSchema,
  SetRoomMinutesSchema,
  HotelParamQuerySchema,
  ImportRoomsSchema,
  SetOccupancySchema,
  SetRoomStatusSchema,
  UpdateHotelRoomSchema,
} from './types.js';
import { validateBody, validateQuery } from '../../middleware/validation.js';
import { UnauthorizedError } from '../../lib/errors.js';

/** Thin HTTP adapter (ADR-076). The actor is always req.auth; no route accepts an identity. */
type Handler = (req: Request) => Promise<unknown>;

function handle(fn: Handler, status = 200) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.auth) throw new UnauthorizedError();
      const data = await fn(req);
      res.status(status).json({ status: 'success', data, meta: { timestamp: new Date().toISOString(), request_id: req.requestId } });
    } catch (error) {
      next(error);
    }
  };
}

export const housekeepingController = {
  readiness: [handle((req) => housekeepingService.readiness(req.auth!))],
  todayPrompt: [handle((req) => housekeepingService.todayPrompt(req.auth!))],
  getSetup: [
    validateQuery(HotelParamQuerySchema),
    handle((req) => housekeepingService.getSetup(req.auth!, String(req.query['hotel_id']))),
  ],
  seedFromHistory: [
    validateQuery(HotelParamQuerySchema),
    handle((req) => housekeepingService.seedFromHistory(req.auth!, String(req.query['hotel_id']))),
  ],
  importRooms: [
    validateBody(ImportRoomsSchema),
    handle((req) => housekeepingService.importRooms(req.auth!, req.body.hotel_id, req.body.rooms, req.ip)),
  ],
  updateHotelRoom: [
    validateBody(UpdateHotelRoomSchema),
    handle((req) => housekeepingService.updateHotelRoom(req.auth!, req.params['room_id']!, req.body, req.ip)),
  ],
  board: [
    validateQuery(BoardQuerySchema),
    handle((req) => housekeepingService.board(req.auth!, req.query as never)),
  ],
  assignRooms: [
    validateBody(AssignRoomsSchema),
    handle((req) => housekeepingService.assignRooms(req.auth!, req.body, undefined, req.ip)),
  ],
  copyAssignments: [
    validateBody(CopyAssignmentsSchema),
    handle((req) => housekeepingService.copyAssignments(req.auth!, req.body, undefined, req.ip)),
  ],
  setRoomMinutes: [
    validateBody(SetRoomMinutesSchema),
    handle((req) => housekeepingService.setRoomMinutes(req.auth!, req.body, req.ip)),
  ],
  setOccupancy: [
    validateBody(SetOccupancySchema),
    handle((req) => housekeepingService.setOccupancy(req.auth!, req.body, undefined, req.ip)),
  ],
  startRoom: [handle((req) => housekeepingService.startRoom(req.auth!, req.params['room_id']!, req.ip))],
  cancelStart: [handle((req) => housekeepingService.cancelStart(req.auth!, req.params['room_id']!, req.ip))],
  finishRoom: [handle((req) => housekeepingService.finishRoom(req.auth!, req.params['room_id']!, req.ip))],
  setStatus: [
    validateBody(SetRoomStatusSchema),
    handle((req) => housekeepingService.setStatus(req.auth!, req.params['room_id']!, req.body, undefined, req.ip)),
  ],
};
