export function orderTotal(order) {
    if (order.total == null) {
        throw new Error(`Order ${order.id} has no total`);
    }
    return order.total;
}
//# sourceMappingURL=thrower.js.map