export const me = { _id: "user-1", displayName: "Alex", email: "alex@example.test" };
export const other = { _id: "user-2", displayName: "Sam", email: "sam@example.test" };

export const households = [
  { _id: "a", name: "Maple House", createdBy: me._id, members: [me, other] },
  { _id: "b", name: "Elm House", createdBy: other._id, members: [other, me] },
];

// Replace Firebase only in the test browser. Exercise the actual app, API client
// and same-origin requests, with no credentials or live backend required.
export async function mockHouseholds(page) {
  await page.route(/\/src\/firebase\.js(\?|$)/, route => route.fulfill({
    contentType: "text/javascript",
    body: `export const authConfigured = true;
      export const auth = { currentUser: {
        ...${JSON.stringify(me)}, uid: "test-user", getIdToken: async () => "test-token"
      }};`,
  }));
  await page.route(/\/src\/AuthContext\.jsx(\?|$)/, route => route.fulfill({
    contentType: "text/javascript",
    body: `import { auth } from "/src/firebase.js";
      export const AuthProvider = ({ children }) => children;
      export const useAuth = () => ({ currentUser: auth.currentUser, authLoading: false });`,
  }));

  const responses = {
    "/api/roommates/me": me,
    "/api/households": households,
    "/api/households/a/chores": [{ _id: "1", title: "Sweep the porch", assignedTo: me }],
    "/api/households/b/chores": [{ _id: "2", title: "Water the garden", assignedTo: me }],
    "/api/households/a/expenses/balances/summary": [{ roommateId: me._id, balance: 0 }],
    "/api/households/b/expenses/balances/summary": [{ roommateId: me._id, balance: -12 }],
    "/api/households/a/events/upcoming": [],
    "/api/households/b/events/upcoming": [],
  };
  await page.route("**/api/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (route.request().method() !== "GET" || !(path in responses)) {
      throw new Error(`Unexpected request: ${route.request().method()} ${path}`);
    }
    return route.fulfill({ json: responses[path] });
  });
}
