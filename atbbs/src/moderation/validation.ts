import { parseAtUri } from "@atbbs/atproto";
import { POST } from "../config";
import { isCanonicalResourceUri } from "@atcute/lexicons/syntax";

export function isValidPostUri(value: string): boolean {
  return isCanonicalResourceUri(value) && parseAtUri(value).collection === POST;
}
