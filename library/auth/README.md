# Auth

`Authenticator` verifies requests and issues sessions after a contributed factor succeeds. Password
login uses that same slot. An explicit Bearer credential takes precedence over cookies; an invalid
or empty Bearer does not fall back to a cookie.

`Authorizer` checks verified admin and authentication-method requirements. The user directory and
Admin service contract belong to Principal; Project still owns access to its own resources.

`AuthSessions` stores token hashes and authentication method references (AMR). Existing sessions
remain readable. Connection liveness checks do not renew them.
