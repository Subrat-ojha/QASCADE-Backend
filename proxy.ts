import type { NextRequest } from "next/server";
import { getAuth } from "@/lib/auth/server";

let middleware: ((request: NextRequest) => Promise<Response>) | undefined;

export default async function proxy(request: NextRequest) {
  if (!middleware) {
    middleware = getAuth().middleware({
      loginUrl: "/auth/sign-in",
      publicRoutes: ["/", "/auth/sign-in", "/auth/sign-up", "/auth/forgot-password", "/auth/reset-password", "/qascade-logo.svg", "/qascade-mark.svg"],
    });
  }
  return middleware(request);
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico).*)"],
};
