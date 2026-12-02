import { protectedProcedure, router } from "../_core/trpc";
import { claimsDeskAskInputSchema } from "../../shared/claimsDeskAsk";
import {
  askClaimsDesk,
  type ClaimsDeskAskDependencies,
} from "../claimsDeskAsk";

/** Parent may construct this with an audited referenceReader adapter after the audit is ready. */
export function createClaimsDeskAskRouter(
  dependencies: ClaimsDeskAskDependencies = {}
) {
  return router({
    ask: protectedProcedure
      .input(claimsDeskAskInputSchema)
      .mutation(({ input, ctx }) =>
        askClaimsDesk(
          input,
          ctx.user,
          ctx.req.headers["x-impersonate-handler-id"],
          dependencies
        )
      ),
  });
}

/** Default is deliberately fail-closed: no unaudited/placeholder reference facts. */
export const claimsDeskAskRouter = createClaimsDeskAskRouter();
