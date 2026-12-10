/** One GraphQL request the fake received. */
export interface FakeFirefliesRequest {
    authorization: string | null;
    query: string;
    variables: Record<string, unknown>;
}

/** Answers the n-th request (0-based); the test supplies it. */
export type FakeFirefliesHandler = (request: FakeFirefliesRequest, index: number) => Response;

/** A running fake Fireflies GraphQL endpoint. */
export interface FakeFireflies {
    endpoint: string;
    requests: FakeFirefliesRequest[];
    stop(): Promise<void>;
}

/** The body of a GraphQL request as clients send it. */
interface GraphqlRequestBody {
    query: string;
    variables?: Record<string, unknown>;
}

/** Starts a `Bun.serve` on a free port that records every GraphQL request and answers it with `handler`. */
export function startFakeFireflies(handler: FakeFirefliesHandler): FakeFireflies {
    const requests: FakeFirefliesRequest[] = [];
    const server = Bun.serve({
        port: 0,
        async fetch(req) {
            // The test's own client sends this shape.
            const body = (await req.json()) as GraphqlRequestBody;
            const request = {
                authorization: req.headers.get('Authorization'),
                query: body.query,
                variables: body.variables ?? {},
            };
            requests.push(request);
            return handler(request, requests.length - 1);
        },
    });

    return {
        endpoint: `http://localhost:${server.port}/graphql`,
        requests,
        stop: () => server.stop(true),
    };
}
