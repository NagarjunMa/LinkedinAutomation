from app.models.job import UserProfile


def test_profile_stores_target_market_and_job_description(db_session):
    db_session.add(UserProfile(user_id="u-target", target_market="IN", target_job_description="Build APIs"))
    db_session.commit()
    row = db_session.query(UserProfile).filter_by(user_id="u-target").one()
    assert (row.target_market, row.target_job_description) == ("IN", "Build APIs")
