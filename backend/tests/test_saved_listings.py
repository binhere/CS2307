"""The saved-listing ids behind the heart button and the "Tin đã lưu" page.

The query's result order was checked against PostgreSQL (newest save first, an unsaved listing
left out); these tests pin that contract without a database.
"""

import unittest
from unittest.mock import patch

from src.services.feedback import repository


class SavedListingTests(unittest.TestCase):
    def test_the_newest_save_comes_first_and_the_database_order_is_kept(self):
        rows = [{"listing_id": 45728598}, {"listing_id": None}, {"listing_id": 44961905}]
        with patch.object(repository.postgres_client, "fetch_mappings", return_value=rows) as fetch:
            listing_ids = repository.get_saved_listing_ids(4)
        statement = " ".join(fetch.call_args.args[0].split())
        # The outer query, after the latest save/unsave per listing is chosen, orders by save time.
        self.assertTrue(statement.endswith("WHERE action_type = 'save' ORDER BY created_at DESC, id DESC"), statement)
        self.assertEqual(fetch.call_args.kwargs, {"user_id": 4})
        self.assertEqual(listing_ids, [45728598, 44961905])


if __name__ == "__main__":
    unittest.main()
