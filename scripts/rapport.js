// Run: docker exec -i mongodb_dev mongosh -u admin -p admin --authenticationDatabase admin app_db < scripts/rapport.js

(() => {
  print(' RAPPORT — collection restaurants');

  // 1. Total
  const total = db.restaurants.countDocuments();
  print(`\n1) Nombre total de restaurants : ${total}`);

  // 2. Top 5 des cuisines
  const topCuisines = db.restaurants.aggregate([
    { $group: { _id: '$cuisine', count: { $sum: 1 } } },
    { $sort: { count: -1 } }
  ]).toArray();

  print(`\n2) Top 5 des cuisines les plus fréquentes (sur ${topCuisines.length} distinctes) :`);
  topCuisines.slice(0, 5).forEach((item, i) => {
    print(`   ${i + 1}. ${item._id || 'Non spécifié'} : ${item.count}`);
  });

  // 3. Répartition par borough
  const statsBorough = db.restaurants.aggregate([
    { $group: { _id: '$borough', count: { $sum: 1 } } },
    { $sort: { count: -1 } }
  ]).toArray();

  const boroughSum = statsBorough.reduce((acc, curr) => acc + curr.count, 0);

  print(`\n3) Nombre de restaurants par arrondissement (${statsBorough.length} distincts) :`);
  statsBorough.forEach(({ _id, count }) => {
    print(`   - ${_id || 'Inconnu'} : ${count}`);
  });
  print(`   (somme des arrondissements : ${boroughSum})`);

})();