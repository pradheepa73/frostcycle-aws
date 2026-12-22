import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { HttpError, errorResponse, json, parseJsonBody } from '../shared/http';
import * as h from './handlers';

const routes: Record<string, (ctx: h.Ctx) => Promise<h.Reply>> = {
  'PUT /api/groups/{g}': h.createGroup,
  'GET /api/groups/{g}': h.getGroup,
  'POST /api/groups/{g}/join': h.join,
  'POST /api/groups/{g}/bans': h.addBan,
  'DELETE /api/groups/{g}/bans/{minP}/{maxP}': h.deleteBan,
  'POST /api/groups/{g}/lock-open': h.lockOpen,
  'POST /api/groups/{g}/versions/{v}/lock-sig': h.lockSig,
  'POST /api/groups/{g}/versions/{v}/stamp': h.stamp,
  'POST /api/groups/{g}/versions/{v}/beacon': h.beacon,
  'POST /api/groups/{g}/versions/{v}/ringsig': h.ringSig,
  'PUT /api/groups/{g}/versions/{v}/envelopes/{receiverP}': h.putEnvelope,
  'GET /api/groups/{g}/bundle': h.bundle,
};

export const handler = async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => {
  try {
    const route = routes[`${event.httpMethod} ${event.resource}`];
    if (!route) throw new HttpError(404, 'NO_ROUTE', 'not found');
    // blindId is injected by the authorizer Lambda; this function can never compute it (no KMS permission).
    const blindId = event.requestContext.authorizer?.blindId as string | undefined;
    const g = event.pathParameters?.g;
    if (!blindId || !/^[0-9a-f]{64}$/.test(blindId) || !g) throw new HttpError(401, 'UNAUTHORIZED', 'unauthorized');
    const body = event.httpMethod === 'GET' || event.httpMethod === 'DELETE' ? {} : parseJsonBody(event.body, event.isBase64Encoded);
    const reply = await route({ g, blindId, params: event.pathParameters ?? {}, body });
    return json(reply.status, reply.body);
  } catch (e) {
    return errorResponse(e);
  }
};
