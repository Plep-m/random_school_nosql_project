(() => {
  db = db.getSiblingDB("sample_mflix");

  print("=== Q11 - Top 5 des genres par nombre de films ===");
  db.movies.aggregate([
    { $unwind: "$genres" },
    { $group: { _id: "$genres", nbFilms: { $sum: 1 } } },
    { $sort: { nbFilms: -1 } },
    { $limit: 5 }
  ]).forEach((g) => print("   " + g._id + " : " + g.nbFilms));

  print("\n=== Q12 - Nombre de films par decennie (top 3) ===");
  db.movies.aggregate([
    { $match: { year: { $type: "int" } } },
    { $project: { decade: { $subtract: ["$year", { $mod: ["$year", 10] }] } } },
    { $group: { _id: "$decade", nbFilms: { $sum: 1 } } },
    { $sort: { nbFilms: -1 } },
    { $limit: 3 }
  ]).forEach((d) => print("   " + d._id + "s : " + d.nbFilms + " films"));

  print("\n=== Q13 - Note IMDB moyenne des films Drama (notes numeriques uniquement) ===");
  db.movies.aggregate([
    { $match: { genres: "Drama", "imdb.rating": { $type: "number" } } },
    { $group: { _id: null, moyenne: { $avg: "$imdb.rating" }, nbFilms: { $sum: 1 } } }
  ]).forEach((r) => print("   moyenne = " + r.moyenne.toFixed(4) + " sur " + r.nbFilms + " films"));

  print("\n=== Q14 - Top 3 realisateurs par nombre de films ===");
  db.movies.aggregate([
    { $unwind: "$directors" },
    { $group: { _id: "$directors", nbFilms: { $sum: 1 } } },
    { $sort: { nbFilms: -1 } },
    { $limit: 3 }
  ]).forEach((r) => print("   " + r._id + " : " + r.nbFilms + " films"));

  print("\n=== Q15 - Top 5 des films les plus commentes ($lookup inverse) ===");
  db.comments.aggregate([
    { $group: { _id: "$movie_id", nbCommentaires: { $sum: 1 } } },
    { $sort: { nbCommentaires: -1 } },
    { $limit: 5 },
    { $lookup: { from: "movies", localField: "_id", foreignField: "_id", as: "movie" } },
    { $unwind: { path: "$movie", preserveNullAndEmptyArrays: true } },
    { $project: { _id: 0, title: { $ifNull: ["$movie.title", "(film introuvable)"] }, nbCommentaires: 1 } }
  ]).forEach((m) => print("   " + m.title + " : " + m.nbCommentaires + " commentaires"));
})();
