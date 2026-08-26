(() => {
  db = db.getSiblingDB("shop");

  db.users.drop();
  db.products.drop();
  db.orders.drop();

  const BASE_DATE = new Date("2026-01-01T00:00:00Z");
  const dayOffset = (n) => new Date(BASE_DATE.getTime() + n * 24 * 60 * 60 * 1000);

  const firstNames = ["Alice", "Bruno", "Chloe", "David", "Emma", "Farid", "Gabrielle", "Hugo", "Ines", "Julien", "Karim", "Lea", "Marc", "Nora", "Oscar"];
  const lastNames = ["Martin", "Bernard", "Dubois", "Thomas", "Robert", "Richard", "Petit", "Durand", "Leroy", "Moreau", "Simon", "Laurent", "Lefebvre", "Michel", "Garcia"];
  const cities = ["Paris", "Lyon", "Marseille", "Lille", "Bordeaux"];

  const users = firstNames.map((first, i) => {
    const last = lastNames[i];
    return {
      _id: "u" + (i + 1),
      name: first + " " + last,
      email: (first + "." + last + "@example.com").toLowerCase(),
      city: cities[i % cities.length],
      createdAt: dayOffset(i)
    };
  });
  db.users.insertMany(users);

  const products = [
    { _id: "p1", name: "Wireless Mouse", category: "Electronics", price: 19.99, stock: 120 },
    { _id: "p2", name: "Bluetooth Speaker", category: "Electronics", price: 39.99, stock: 80 },
    { _id: "p3", name: "USB-C Cable", category: "Electronics", price: 9.99, stock: 300 },
    { _id: "p4", name: "Laptop Stand", category: "Electronics", price: 29.99, stock: 60 },
    { _id: "p5", name: "The Pragmatic Programmer", category: "Books", price: 34.99, stock: 40 },
    { _id: "p6", name: "Clean Code", category: "Books", price: 32.50, stock: 45 },
    { _id: "p7", name: "Atomic Habits", category: "Books", price: 16.99, stock: 100 },
    { _id: "p8", name: "Sapiens", category: "Books", price: 18.50, stock: 90 },
    { _id: "p9", name: "Cotton T-Shirt", category: "Clothing", price: 14.99, stock: 200 },
    { _id: "p10", name: "Denim Jacket", category: "Clothing", price: 59.99, stock: 35 },
    { _id: "p11", name: "Running Shoes", category: "Clothing", price: 74.99, stock: 50 },
    { _id: "p12", name: "Wool Scarf", category: "Clothing", price: 22.50, stock: 70 },
    { _id: "p13", name: "Organic Coffee 250g", category: "Food", price: 11.99, stock: 150 },
    { _id: "p14", name: "Dark Chocolate Bar", category: "Food", price: 4.50, stock: 400 },
    { _id: "p15", name: "Olive Oil 1L", category: "Food", price: 13.99, stock: 90 },
    { _id: "p16", name: "Green Tea Box", category: "Food", price: 7.99, stock: 180 },
    { _id: "p17", name: "Building Blocks Set", category: "Toys", price: 24.99, stock: 65 },
    { _id: "p18", name: "Puzzle 1000pcs", category: "Toys", price: 15.99, stock: 55 },
    { _id: "p19", name: "RC Car", category: "Toys", price: 44.99, stock: 30 },
    { _id: "p20", name: "Board Game Classic", category: "Toys", price: 27.99, stock: 40 }
  ];
  db.products.insertMany(products);

  const statuses = ["pending", "paid", "shipped", "delivered", "cancelled"];
  const round2 = (n) => Math.round(n * 100) / 100;

  const orders = [];
  for (let i = 1; i <= 40; i++) {
    const user = users[(i - 1) % users.length];
    const itemCount = (i % 3) + 1;

    const items = [];
    for (let k = 0; k < itemCount; k++) {
      const product = products[(i * 7 + k * 3) % products.length];
      const quantity = ((i + k) % 3) + 1;
      items.push({
        product_id: product._id,
        quantity: quantity,
        unit_price: product.price
      });
    }

    const total = round2(items.reduce((sum, it) => sum + it.quantity * it.unit_price, 0));

    orders.push({
      _id: "o" + i,
      user_id: user._id,
      items: items,
      status: statuses[(i - 1) % statuses.length],
      total: total,
      createdAt: dayOffset(i)
    });
  }
  db.orders.insertMany(orders);

  db.users.createIndex({ email: 1 }, { unique: true });
  db.orders.createIndex({ user_id: 1 });
  db.orders.createIndex({ "items.product_id": 1 });

  print("users: " + db.users.countDocuments());
  print("products: " + db.products.countDocuments());
  print("orders: " + db.orders.countDocuments());
})();
