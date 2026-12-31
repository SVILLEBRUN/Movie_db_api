# Movie DB API

Express 5 API on MongoDB (Mongoose), in CommonJS JavaScript, on Node 26 with pnpm. There is no front end in this repository.

- `app.js` builds the app. `server.js` reads `.env`, connects to the database and listens on port 3000.
- Every route starts with `/movie-db-app/api`: `routes/movies.js`, `routes/auth.js` and `routes/config.js`.
- A push to `master` builds and publishes the Docker image (`.github/workflows/docker-image.yml`).

## Commands

| Command | Use |
| --- | --- |
| `pnpm install` | Install the dependencies |
| `pnpm test` | Run the whole suite, database included. Nothing to start or configure |
| `node --test test/movies.test.js` | Run one file |
| `pnpm test:image` | Build the production image, start it next to a temporary MongoDB and query it. Needs Docker |

Pull requests run `pnpm test` and `pnpm test:image` (`.github/workflows/ci.yml`).

## Tests

Every change of behavior ships with its tests, in the same commit.

- **New feature**: test the normal case, the edge cases and, if the route is protected, who must be refused.
- **Bug fixed**: first write a test that fails because of the bug, then fix it. If a known failure (`todo`) already covers it, remove its mark.
- **Behavior changed on purpose**: adapt the tests concerned and say so in your summary. Never weaken or delete a correct test to make it pass.
- **No test needed**: text, style, documentation, or a refactoring that is already covered.

Before saying that the work is done, run `pnpm test` and give the result. If you changed the `Dockerfile`, the dependencies or `server.js`, run `pnpm test:image` too.

### Adding a test

Copy the start of `test/movies.test.js`: `startApi()` runs the real app on a temporary MongoDB, and returns `request`, `registerAs(role)` and `stop`. Go through HTTP, and check the answer. After a refusal, also check that the database has not changed.

### Pitfalls

- Never test with `server.js` and a real `.env`: development and production share the same database. Tests only load `app.js`.
- `test/network-guard.js` cuts any connection that leaves the machine and fails the test, even if the app catches the error. Play the outside service instead: `config.test.js` does it for TMDB, `google.test.js` for Google.
- The rate limits are kept in memory and shared by all the tests of a file. Send `ip: newVisitor()` with the login and registration requests.
- `GET /config/fix_data_in_db` answers before its writes are done: wait for the result, as `waitForPoster` does.
- A `todo` test is a known failure: it is displayed among the failures, but the command still succeeds.
- The error traces in the output of `pnpm test` are the logs of the app for the refusals being tested. Only look at the `fail` line.
