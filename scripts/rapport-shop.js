(() => {
  db = db.getSiblingDB("shop");

  print("\nTotaux : " +
    db.users.countDocuments() + " clients, " +
    db.products.countDocuments() + " produits, " +
    db.orders.countDocuments() + " commandes");

  // 1. Chiffre d'affaires et nombre de commandes par statut
  print("\n1) Chiffre d'affaires et nombre de commandes par statut :");
  db.orders.aggregate([
    { $group: { _id: "$status", nbCommandes: { $sum: 1 }, ca: { $sum: "$total" } } },
    { $sort: { ca: -1 } }
  ]).forEach((s) => {
    print("   - " + s._id + " : " + s.nbCommandes + " commandes, " + s.ca.toFixed(2) + " €");
  });

  // 2. Top 5 clients par montant total dépensé
  print("\n2) Top 5 clients par montant total dépensé :");
  db.orders.aggregate([
    { $group: { _id: "$user_id", totalDepense: { $sum: "$total" }, nbCommandes: { $sum: 1 } } },
    { $sort: { totalDepense: -1 } },
    { $limit: 5 },
    { $lookup: { from: "users", localField: "_id", foreignField: "_id", as: "user" } },
    { $unwind: "$user" }
  ]).toArray().forEach((c, i) => {
    print("   " + (i + 1) + ". " + c.user.name + " (" + c.user.city + ") : " +
      c.totalDepense.toFixed(2) + " € sur " + c.nbCommandes + " commande(s)");
  });

  // 3. Top 5 produits les plus vendus (en quantité)
  print("\n3) Top 5 produits les plus vendus (en quantité) :");
  db.orders.aggregate([
    { $unwind: "$items" },
    { $group: { _id: "$items.product_id", qte: { $sum: "$items.quantity" }, revenu: { $sum: { $multiply: ["$items.quantity", "$items.unit_price"] } } } },
    { $sort: { qte: -1 } },
    { $limit: 5 },
    { $lookup: { from: "products", localField: "_id", foreignField: "_id", as: "product" } },
    { $unwind: "$product" }
  ]).toArray().forEach((p, i) => {
    print("   " + (i + 1) + ". " + p.product.name + " (" + p.product.category + ") : " +
      p.qte + " unités vendues, " + p.revenu.toFixed(2) + " € de revenu");
  });

  // 4. Top 5 catégories de produits par chiffre d'affaires
  print("\n4) Top 5 catégories de produits par chiffre d'affaires :");
  db.orders.aggregate([
    { $unwind: "$items" },
    { $lookup: { from: "products", localField: "items.product_id", foreignField: "_id", as: "product" } },
    { $unwind: "$product" },
    { $group: { _id: "$product.category", ca: { $sum: { $multiply: ["$items.quantity", "$items.unit_price"] } } } },
    { $sort: { ca: -1 } },
    { $limit: 5 }
  ]).toArray().forEach((c, i) => {
    print("   " + (i + 1) + ". " + c._id + " : " + c.ca.toFixed(2) + " €");
  });

  // 5. Panier moyen par ville du client (villes avec au moins 8 commandes, pour un échantillon significatif)
  print("\n5) Top 5 villes par panier moyen (>= 8 commandes) :");
  db.orders.aggregate([
    { $lookup: { from: "users", localField: "user_id", foreignField: "_id", as: "user" } },
    { $unwind: "$user" },
    { $group: { _id: "$user.city", panierMoyen: { $avg: "$total" }, nbCommandes: { $sum: 1 } } },
    { $match: { nbCommandes: { $gte: 8 } } },
    { $sort: { panierMoyen: -1 } },
    { $limit: 5 }
  ]).toArray().forEach((v, i) => {
    print("   " + (i + 1) + ". " + v._id + " : " + v.panierMoyen.toFixed(2) + " € en moyenne sur " + v.nbCommandes + " commandes");
  });

})();
