import { Resend } from "resend";
import { getServerEnv } from "@/lib/env";

let resendClient: Resend | null = null;

export function getResendClient(): Resend {
  if (!resendClient) {
    const env = getServerEnv();
    resendClient = new Resend(env.RESEND_API_KEY || "re_local_placeholder");
  }
  return resendClient;
}
