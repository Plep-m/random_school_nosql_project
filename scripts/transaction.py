import os
from pymongo import MongoClient

MONGO_URI = os.environ.get("MONGO_RS_URI", "mongodb://localhost:27018/?replicaSet=rs0")
client = MongoClient(MONGO_URI)
db = client["sample_mflix"]


class SimulatedFailure(Exception):
    pass


def delete_comment_and_decrement(comment_id, simulate_failure_before_commit=False):
    comment = db.comments.find_one({"_id": comment_id})
    if comment is None:
        raise ValueError(f"comment {comment_id} introuvable")
    movie_id = comment["movie_id"]

    def callback(session):
        db.comments.delete_one({"_id": comment_id}, session=session)
        db.movies.update_one(
            {"_id": movie_id},
            {"$inc": {"num_mflix_comments": -1}},
            session=session,
        )
        if simulate_failure_before_commit:
            raise SimulatedFailure("panne simulee avant le commit")

    with client.start_session() as session:
        session.with_transaction(callback)

    return movie_id


def snapshot(comment_id, movie_id):
    comment_exists = db.comments.count_documents({"_id": comment_id}) == 1
    movie = db.movies.find_one({"_id": movie_id}, {"num_mflix_comments": 1, "title": 1})
    return comment_exists, movie


def a_valid_comment(skip=0):
    """Un commentaire dont le movie_id correspond a un film existant (les
    commentaires orphelins de la Q2 ne conviendraient pas pour la demo)."""
    pipeline = [
        {"$lookup": {"from": "movies", "localField": "movie_id", "foreignField": "_id", "as": "m"}},
        {"$match": {"m": {"$ne": []}}},
        {"$skip": skip},
        {"$limit": 1},
    ]
    return next(iter(db.comments.aggregate(pipeline)))


def demo_commit():
    comment = a_valid_comment(skip=0)
    comment_id, movie_id = comment["_id"], comment["movie_id"]

    before_exists, before_movie = snapshot(comment_id, movie_id)
    print("=== Transaction reussie (commit) ===")
    print(f"avant : commentaire present = {before_exists}, num_mflix_comments = {before_movie['num_mflix_comments']}")

    delete_comment_and_decrement(comment_id)

    after_exists, after_movie = snapshot(comment_id, movie_id)
    print(f"apres : commentaire present = {after_exists}, num_mflix_comments = {after_movie['num_mflix_comments']}")
    assert after_exists is False
    assert after_movie["num_mflix_comments"] == before_movie["num_mflix_comments"] - 1
    print("OK : suppression + decrement appliques ensemble, atomiquement.\n")


def demo_abort():
    comment = a_valid_comment(skip=1)
    comment_id, movie_id = comment["_id"], comment["movie_id"]

    before_exists, before_movie = snapshot(comment_id, movie_id)
    print("=== Transaction avortee (abortTransaction) ===")
    print(f"avant : commentaire present = {before_exists}, num_mflix_comments = {before_movie['num_mflix_comments']}")

    try:
        delete_comment_and_decrement(comment_id, simulate_failure_before_commit=True)
    except SimulatedFailure:
        print("panne simulee levee dans la transaction -> abort automatique")

    after_exists, after_movie = snapshot(comment_id, movie_id)
    print(f"apres : commentaire present = {after_exists}, num_mflix_comments = {after_movie['num_mflix_comments']}")
    assert after_exists is True
    assert after_movie["num_mflix_comments"] == before_movie["num_mflix_comments"]
    print("OK : rien n'a ete applique, ni la suppression ni le decrement (rollback complet).\n")


if __name__ == "__main__":
    demo_abort()
    demo_commit()
