export interface Order {
    id: string;
    total: number | null;
}

export function orderTotal(order: Order): number {
    if (order.total == null) {
        throw new Error(`Order ${order.id} has no total`);
    }

    return order.total;
}
