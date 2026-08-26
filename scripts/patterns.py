import os
from pymongo import MongoClient, UpdateOne

MONGO_URI = os.environ.get("MONGO_URI", "mongodb://admin:admin@localhost:27017/?authSource=admin")
client = MongoClient(MONGO_URI)
db = client["sample_mflix"]


def real_comment_counts():
    pipeline = [{"$group": {"_id": "$movie_id", "count": {"$sum": 1}}}]
    return {doc["_id"]: doc["count"] for doc in db.comments.aggregate(pipeline)}


def q16_reconcile():
    counts = real_comment_counts()

    total = 0
    incoherents = 0
    examples = []
    for movie in db.movies.find({}, {"num_mflix_comments": 1, "title": 1}):
        total += 1
        declared = movie.get("num_mflix_comments", 0)
        real = counts.get(movie["_id"], 0)
        if declared != real:
            incoherents += 1
            if len(examples) < 5:
                examples.append((movie.get("title"), declared, real))

    print(f"Q16 - films analyses : {total}")
    print(f"Q16 - films au compteur incoherent : {incoherents}")
    print("Q16 - exemples (title, declare, reel) :")
    for ex in examples:
        print("   ", ex)
    return incoherents


def q17_fix():
    counts = real_comment_counts()

    operations = []
    for movie in db.movies.find({}, {"num_mflix_comments": 1}):
        declared = movie.get("num_mflix_comments", 0)
        real = counts.get(movie["_id"], 0)
        if declared != real:
            operations.append(
                UpdateOne({"_id": movie["_id"]}, {"$set": {"num_mflix_comments": real}})
            )

    modified = 0
    BATCH_SIZE = 1000
    for i in range(0, len(operations), BATCH_SIZE):
        batch = operations[i:i + BATCH_SIZE]
        if batch:
            result = db.movies.bulk_write(batch, ordered=False)
            modified += result.modified_count

    print(f"Q17 - operations envoyees : {len(operations)}")
    print(f"Q17 - modifiedCount total : {modified}")

    remaining = q16_reconcile()
    print(f"Q17 - incoherences restantes apres correction : {remaining}")
    return modified


def q18_subset():
    pipeline = [
        {"$group": {"_id": "$movie_id", "count": {"$sum": 1}}},
        {"$sort": {"count": -1}},
        {"$limit": 10},
    ]
    top10 = list(db.comments.aggregate(pipeline))

    for entry in top10:
        movie_id = entry["_id"]
        recent = list(
            db.comments.find(
                {"movie_id": movie_id},
                {"_id": 0, "name": 1, "text": 1, "date": 1},
            )
            .sort("date", -1)
            .limit(3)
        )
        db.movies.update_one({"_id": movie_id}, {"$set": {"recent_comments": recent}})

    print("Q18 - top 10 films les plus commentes mis a jour avec recent_comments")

    check = db.movies.find_one({"_id": top10[0]["_id"]}, {"title": 1, "recent_comments": 1})
    print(f"Q18 - verification sur '{check['title']}' :")
    print(f"   nb sous-documents dans recent_comments : {len(check['recent_comments'])}")
    for c in check["recent_comments"]:
        print("   -", c)


if __name__ == "__main__":
    print("=" * 50)
    q16_reconcile()
    print("=" * 50)
    q17_fix()
    print("=" * 50)
    q18_subset()
    print("=" * 50)
