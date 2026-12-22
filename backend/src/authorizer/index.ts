// The ONLY code that may call kms:GenerateMac. It validates the Cognito access token, then derives
//   blindId = HMAC_KMS("FC14-BLIND" ‖ cognitoSub ‖ groupId)
// and passes only blindId (never the Cognito sub) to the API Lambda through the request context.
import { GenerateMacCommand, KMSClient } from '@aws-sdk/client-kms';
import { CognitoJwtVerifier } from 'aws-jwt-verify';
import type { APIGatewayRequestAuthorizerEvent, APIGatewayAuthorizerResult } from 'aws-lambda';
import { blindMessage, toHex } from '../shared/fc-codec';

const kms = new KMSClient({});

let verifier: ReturnType<typeof makeVerifier> | undefined;
function makeVerifier() {
  return CognitoJwtVerifier.create({
    userPoolId: process.env.USER_POOL_ID!,
    clientId: process.env.USER_POOL_CLIENT_ID!,
    tokenUse: 'access',
  });
}

const GROUP_ID = /^[0-9a-f]{32}$/;

function policy(effect: 'Allow' | 'Deny', resource: string, context?: Record<string, string>): APIGatewayAuthorizerResult {
  return {
    principalId: 'frostcycle',
    policyDocument: {
      Version: '2012-10-17',
      Statement: [{ Action: 'execute-api:Invoke', Effect: effect, Resource: resource }],
    },
    context,
  };
}

export const handler = async (event: APIGatewayRequestAuthorizerEvent): Promise<APIGatewayAuthorizerResult> => {
  const header = event.headers?.Authorization ?? event.headers?.authorization;
  const token = header?.replace(/^Bearer\s+/i, '');
  const groupId = event.pathParameters?.g;
  // Throwing "Unauthorized" makes API Gateway answer 401 without revealing why.
  if (!token || !groupId || !GROUP_ID.test(groupId)) throw new Error('Unauthorized');

  let sub: string;
  try {
    verifier ??= makeVerifier();
    sub = (await verifier.verify(token)).sub;
  } catch {
    throw new Error('Unauthorized');
  }

  const mac = await kms.send(
    new GenerateMacCommand({
      KeyId: process.env.BLIND_KEY_ID!,
      Message: blindMessage(sub, groupId),
      MacAlgorithm: 'HMAC_SHA_256',
    }),
  );
  if (!mac.Mac) throw new Error('Unauthorized');

  // Exact method ARN only: this response is never cached (TTL 0), so it cannot leak across groups.
  return policy('Allow', event.methodArn, { blindId: toHex(mac.Mac) });
};
