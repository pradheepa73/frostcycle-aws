// FrostCycle off-limits rules, written as Cedar policies (Cedar is AWS open source).
// The app asks Cedar "may this person request this off-limits pair?" before signing it.

// A request is allowed only when the requester is one of the two people in the pair.
@id("requester-must-be-in-pair")
permit (principal, action == Action::"RequestBan", resource)
when { context.requesterInPair };

// Each person may request at most `maxRequests` pairs.
@id("request-limit")
forbid (principal, action == Action::"RequestBan", resource)
when { context.requestsUsed >= context.maxRequests };

// Nobody may end up in more than N-4 off-limits pairs, or the draw gets too tight.
@id("involvement-cap")
forbid (principal, action == Action::"RequestBan", resource)
when { context.mostInvolved > context.maxInvolved };
