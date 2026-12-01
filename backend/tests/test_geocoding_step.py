"""The background step that fills in coordinates of posted listings saved without them.

It must store only points in or near the listing's ward, remember addresses it cannot find so they
are not asked again, leave the rest for a retry when the geocoder is down, and hand found points on
to the enrichment step and the dashboard. Locking and retry timing are BackgroundStep's (test_background_step.py).
"""

import unittest
from unittest.mock import patch

import requests

from src.services.listing_submission import geocoding_step
from src.services.listing_submission.geocoding_step import (
    address_queries,
    fill_missing_coordinates,
    is_geocoding_enabled,
    locate_listing,
    locate_pending,
)

# A point in Phường Cát Lái, and one in the old District 1, far from it.
IN_CAT_LAI = (10.77921234567, 106.7571)
IN_DISTRICT_ONE = (10.7769, 106.7009)


def submission(street="Đường Số 60", project="Căn hộ DEFINE", ward="Phường Cát Lái"):
    """A validated listing as stored in properties.submission, with only the fields the job reads."""
    metadata = {key: value for key, value in (("street", street), ("project", project)) if value is not None}
    return {"title": "Bán căn hộ", "ward": ward, "former_district": "Thành phố Thủ Đức", "metadata": metadata}


class FakeGeocoder:
    """Answers queries from a dict; raises a value that is an exception."""

    def __init__(self, answers):
        self.answers, self.queries = answers, []

    def search(self, query):
        self.queries.append(query)
        answer = self.answers.get(query)
        if isinstance(answer, Exception):
            raise answer
        return answer


class FakeDatabase:
    """Returns the given rows for the batch query and records every update."""

    def __init__(self, rows):
        self.rows, self.updates, self.batch_limits = rows, [], []

    def fetch_mappings(self, query, **parameters):
        self.batch_limits.append(parameters["limit"])
        return self.rows

    def execute_write(self, query, **parameters):
        self.updates.append(parameters)


def query(place):
    return f"{place}, Phường Cát Lái, Thành phố Hồ Chí Minh"


class LocateListingTests(unittest.TestCase):
    def test_the_street_is_tried_first_then_the_project(self):
        self.assertEqual(address_queries(submission(), "Phường Cát Lái"), [query("Đường Số 60"), query("Căn hộ DEFINE")])
        self.assertEqual(address_queries(submission(street=" ", project="Căn hộ DEFINE"), "Phường Cát Lái"), [query("Căn hộ DEFINE")])

    def test_a_point_in_the_ward_is_kept_rounded(self):
        geocoder = FakeGeocoder({query("Đường Số 60"): IN_CAT_LAI})
        self.assertEqual(locate_listing(submission(), geocoder), ("found", (10.7792123, 106.7571)))
        self.assertEqual(geocoder.queries, [query("Đường Số 60")])

    def test_a_point_away_from_the_ward_is_ignored_and_the_project_tried(self):
        geocoder = FakeGeocoder({query("Đường Số 60"): IN_DISTRICT_ONE, query("Căn hộ DEFINE"): IN_CAT_LAI})
        self.assertEqual(locate_listing(submission(), geocoder)[0], "found")
        only_away = FakeGeocoder({query("Đường Số 60"): IN_DISTRICT_ONE})
        self.assertEqual(locate_listing(submission(), only_away), ("outside_ward", None))

    def test_listings_that_cannot_be_looked_up_say_why(self):
        self.assertEqual(locate_listing(submission(), FakeGeocoder({})), ("not_found", None))
        self.assertEqual(locate_listing(submission(street=None, project=None), FakeGeocoder({})), ("no_address", None))
        self.assertEqual(locate_listing(submission(ward="Phường Không Có"), FakeGeocoder({})), ("unknown_ward", None))


class FillMissingCoordinatesTests(unittest.TestCase):
    def test_every_outcome_is_stored_so_no_address_is_asked_twice(self):
        database = FakeDatabase([
            {"id": 9000000001, "submission": submission()},
            {"id": 9000000002, "submission": '{"ward": "Phường Cát Lái", "metadata": {"street": "Đường Lạ"}}'},
        ])
        geocoder = FakeGeocoder({query("Đường Số 60"): IN_CAT_LAI})
        with patch.object(geocoding_step, "postgres_client", database):
            outcomes = fill_missing_coordinates(geocoder, batch_size=50)
        self.assertEqual(outcomes, {"found": 1, "not_found": 1})
        self.assertEqual(database.batch_limits, [50])
        self.assertEqual(database.updates, [
            {"id": 9000000001, "status": "found", "coordinates": "10.7792123, 106.7571"},
            {"id": 9000000002, "status": "not_found", "coordinates": None},
        ])

    def test_a_geocoder_failure_leaves_the_rest_for_the_next_pass(self):
        database = FakeDatabase([
            {"id": 9000000001, "submission": submission()},
            {"id": 9000000002, "submission": submission(street="Đường Khác")},
            {"id": 9000000003, "submission": submission()},
        ])
        geocoder = FakeGeocoder({query("Đường Số 60"): IN_CAT_LAI, query("Đường Khác"): requests.ConnectionError("down")})
        with patch.object(geocoding_step, "postgres_client", database):
            outcomes = fill_missing_coordinates(geocoder)
        self.assertEqual(outcomes, {"found": 1, "unavailable": 1})
        self.assertEqual([update["id"] for update in database.updates], [9000000001])


class PassTests(unittest.TestCase):
    def test_found_points_ask_the_enrichment_step_and_the_dashboard_for_a_pass(self):
        with patch.object(geocoding_step, "fill_missing_coordinates", return_value={"found": 2, "not_found": 1}), \
                patch.object(geocoding_step.enrichment_step, "request") as enrichment, \
                patch.object(geocoding_step.dashboard_refresher, "request") as dashboard:
            result = locate_pending(FakeGeocoder({}), batch_size=3)
        self.assertEqual((result.done, result.has_more, result.is_failed), (3, True, False))
        enrichment.assert_called_once_with()
        dashboard.assert_called_once_with()

    def test_a_silent_geocoder_makes_the_step_retry_and_asks_nothing_downstream(self):
        with patch.object(geocoding_step, "fill_missing_coordinates", return_value={"not_found": 1, "unavailable": 1}), \
                patch.object(geocoding_step.enrichment_step, "request") as enrichment, \
                patch.object(geocoding_step.dashboard_refresher, "request") as dashboard:
            result = locate_pending(FakeGeocoder({}), batch_size=100)
        self.assertEqual((result.done, result.has_more, result.is_failed), (1, False, True))
        enrichment.assert_not_called()
        dashboard.assert_not_called()

    def test_the_step_can_be_turned_off_for_local_runs(self):
        for value, expected in (("true", True), ("", True), ("false", False), ("0", False), ("off", False)):
            with patch.object(geocoding_step, "config_value", return_value=value):
                self.assertEqual(is_geocoding_enabled(), expected, value)


if __name__ == "__main__":
    unittest.main()
