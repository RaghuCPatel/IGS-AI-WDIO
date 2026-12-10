/**
 * API for test data (parity M18): a runner-neutral GraphQL client on `fetch` and the Okta token
 * source that keeps a saved sign-in fresh. No API asserts: setup code checks results and throws.
 *
 * @module @igs/mobile-core/api
 */
export {
  GraphQLClient,
  graphQLErrorCodes,
  graphQLErrorMessages,
  redactSecret,
  type GraphQLClientOptions,
  type GraphQLError,
  type GraphQLFetch,
  type GraphQLReport,
  type GraphQLResponseBody,
  type GraphQLResult,
  type GraphQLVariables,
  type TokenSource,
} from "./graphqlClient";
export {
  createOktaTokenSource,
  readOktaTokens,
  saveApiToken,
  type OktaTokenSourceOptions,
  type SavedApiToken,
  type TokenFetch,
} from "./oktaTokenSource";
