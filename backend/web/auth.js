// Sign-in with Cognito SRP. Tokens live in memory only: nothing is written to localStorage/sessionStorage/cookies.
import { CognitoUserPool, CognitoUser, AuthenticationDetails } from 'amazon-cognito-identity-js';

const mem = new Map();
const memoryStorage = {
  setItem: (k, v) => void mem.set(k, String(v)),
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  removeItem: (k) => void mem.delete(k),
  clear: () => mem.clear(),
};

let user = null;
let session = null;

export function signIn(cfg, email, password, getTotp) {
  const pool = new CognitoUserPool({ UserPoolId: cfg.userPoolId, ClientId: cfg.userPoolClientId, Storage: memoryStorage });
  user = new CognitoUser({ Username: email, Pool: pool, Storage: memoryStorage });
  const details = new AuthenticationDetails({ Username: email, Password: password });
  return new Promise((resolve, reject) => {
    user.authenticateUser(details, {
      onSuccess: (s) => ((session = s), resolve()),
      onFailure: () => reject(new Error('Sign-in failed')), // deliberately generic
      totpRequired: async () => {
        try { user.sendMFACode(await getTotp(), this_, 'SOFTWARE_TOKEN_MFA'); } catch (e) { reject(e); }
      },
      newPasswordRequired: () => reject(new Error('Password change required: finish it in Cognito first')),
    });
    const this_ = {
      onSuccess: (s) => ((session = s), resolve()),
      onFailure: () => reject(new Error('Code rejected')),
    };
  });
}

export const accessToken = () => session?.getAccessToken().getJwtToken() ?? null;

export function signOut() {
  user?.signOut();
  mem.clear();
  user = session = null;
}
