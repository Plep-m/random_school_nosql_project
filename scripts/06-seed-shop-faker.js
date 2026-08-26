import { MongoClient } from "mongodb";
import { faker } from "@faker-js/faker";

const NUM_USERS = 1000;
const NUM_PRODUCTS = 200;
const NUM_ORDERS = 5000;

const uri = process.env.MONGO_URI || "mongodb://admin:admin@localhost:27017/?authSource=admin";
const client = new MongoClient(uri);

faker.seed(42);

async function main() {
  await client.connect();
  const db = client.db("shop");

  await db.collection("users").drop().catch(() => {});
  await db.collection("products").drop().catch(() => {});
  await db.collection("orders").drop().catch(() => {});

  const users = Array.from({ length: NUM_USERS }, (_, i) => {
    const firstName = faker.person.firstName();
    const lastName = faker.person.lastName();
    return {
      _id: "u" + (i + 1),
      name: firstName + " " + lastName,
      email: faker.internet.email({ firstName, lastName, provider: "example.com" }).toLowerCase() + "." + (i + 1),
      city: faker.location.city(),
      createdAt: faker.date.past({ years: 2 })
    };
  });
  await db.collection("users").insertMany(users);

  const products = Array.from({ length: NUM_PRODUCTS }, (_, i) => ({
    _id: "p" + (i + 1),
    name: faker.commerce.productName(),
    category: faker.commerce.department(),
    price: Number(faker.commerce.price({ min: 3, max: 300 })),
    stock: faker.number.int({ min: 0, max: 500 })
  }));
  await db.collection("products").insertMany(products);

  const statuses = ["pending", "paid", "shipped", "delivered", "cancelled"];
  const round2 = (n) => Math.round(n * 100) / 100;

  const orders = [];
  for (let i = 1; i <= NUM_ORDERS; i++) {
    const user = faker.helpers.arrayElement(users);
    const itemCount = faker.number.int({ min: 1, max: 5 });
    const orderProducts = faker.helpers.arrayElements(products, itemCount);

    const items = orderProducts.map((product) => ({
      product_id: product._id,
      quantity: faker.number.int({ min: 1, max: 5 }),
      unit_price: product.price
    }));

    const total = round2(items.reduce((sum, it) => sum + it.quantity * it.unit_price, 0));

    orders.push({
      _id: "o" + i,
      user_id: user._id,
      items,
      status: faker.helpers.arrayElement(statuses),
      total,
      createdAt: faker.date.past({ years: 1 })
    });
  }

  const BATCH_SIZE = 1000;
  for (let i = 0; i < orders.length; i += BATCH_SIZE) {
    await db.collection("orders").insertMany(orders.slice(i, i + BATCH_SIZE));
  }

  await db.collection("users").createIndex({ email: 1 }, { unique: true });
  await db.collection("orders").createIndex({ user_id: 1 });
  await db.collection("orders").createIndex({ "items.product_id": 1 });

  console.log("users:", await db.collection("users").countDocuments());
  console.log("products:", await db.collection("products").countDocuments());
  console.log("orders:", await db.collection("orders").countDocuments());

  await client.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
