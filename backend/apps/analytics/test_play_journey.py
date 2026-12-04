"""Product telemetry regression tests: client journey events are not gameplay proofs."""

import uuid

from django.test import TestCase
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.analytics.models import ProductEvent


class PlayJourneyTelemetryTests(TestCase):
    def setUp(self):
        self.client = APIClient()

    def _event(self, event_name, source="lobby", game_type="belote"):
        return self.client.post(
            "/api/v1/analytics/events/",
            {
                "event_id": str(uuid.uuid4()),
                "event_name": event_name,
                "anonymous_id": "journey-anon",
                "session_id": "journey-session",
                "game_type": game_type,
                "metadata": {"source": source},
            },
            format="json",
        )

    def test_journey_event_names_are_accepted_without_identity(self):
        for event_name in (
            "game_selected",
            "table_creation_started",
            "table_created",
            "table_creation_failed",
            "table_join_attempted",
            "table_join_failed",
            "matchmaking_failed",
            "engine_state_received",
        ):
            with self.subTest(event=event_name):
                response = self._event(event_name)
                self.assertEqual(response.status_code, 202)
        self.assertEqual(ProductEvent.objects.count(), 8)
        self.assertFalse(ProductEvent.objects.exclude(user__isnull=True).exists())

    def test_admin_summary_exposes_raw_counts_not_inferred_conversions(self):
        for event_name in (
            "game_selected",
            "game_selected",
            "matchmaking_started",
            "matchmaking_failed",
            "table_creation_started",
            "table_created",
            "table_join_attempted",
            "table_join_failed",
            "engine_state_received",
        ):
            response = self._event(event_name)
            self.assertEqual(response.status_code, 202)

        staff = User.objects.create_user(
            email="journey-staff@mdg.local",
            phone="+261340009981",
            display_name="Journey Admin",
            is_staff=True,
        )
        self.client.force_authenticate(staff)
        response = self.client.get("/api/v1/analytics/summary/")
        self.assertEqual(response.status_code, 200)
        journey = response.data["play_journey"]
        self.assertEqual(journey["source"], "client_telemetry")
        self.assertEqual(journey["unit"], "events")
        self.assertEqual(journey["events"]["game_selected"], 2)
        self.assertEqual(journey["events"]["matchmaking_started"], 1)
        self.assertEqual(journey["events"]["matchmaking_failed"], 1)
        self.assertEqual(journey["events"]["human_match_found"], 0)
        self.assertEqual(journey["events"]["table_creation_started"], 1)
        self.assertEqual(journey["events"]["table_created"], 1)
        self.assertEqual(journey["events"]["table_join_failed"], 1)
        self.assertEqual(journey["events"]["engine_state_received"], 1)
        self.assertNotIn("conversion_rate", journey)
        rows = {row["game_type"]: row for row in journey["by_game"]}
        self.assertEqual(set(rows), {"poker", "belote", "rami", "ludo", "domino"})
        self.assertEqual(rows["belote"]["events"]["game_selected"], 2)
        self.assertEqual(rows["poker"]["events"]["game_selected"], 0)

    def test_unknown_game_labels_are_counted_without_echoing_client_input(self):
        for game in ("ludo", "poker", "", "private-client-label"):
            self.assertEqual(
                self._event("game_selected", game_type=game).status_code, 202
            )
        staff = User.objects.create_user(
            email="journey-split@mdg.local",
            phone="+261340009982",
            display_name="Journey Admin",
            is_staff=True,
        )
        self.client.force_authenticate(staff)
        response = self.client.get("/api/v1/analytics/summary/")
        self.assertEqual(response.status_code, 200)
        journey = response.data["play_journey"]
        self.assertEqual(journey["unattributed_events"]["game_selected"], 2)
        for name, total in journey["events"].items():
            self.assertEqual(
                sum(row["events"][name] for row in journey["by_game"])
                + journey["unattributed_events"][name],
                total,
            )
        self.assertNotContains(response, "private-client-label")

    def test_heartbeat_percentile_uses_nearest_rank_and_valid_numeric_samples(self):
        staff = User.objects.create_user(
            email="journey-latency@mdg.local",
            phone="+261340009983",
            display_name="Journey Admin",
            is_staff=True,
        )
        self.client.force_authenticate(staff)
        url = "/api/v1/analytics/summary/"
        empty = self.client.get(url).data["heartbeat_latency_ms"]
        self.assertEqual(empty, {"samples": 0, "average": None, "p95": None})

        def add_latency(value):
            ProductEvent.objects.create(
                id=uuid.uuid4(),
                event_name="heartbeat_latency",
                metadata={"latency_ms": value},
            )

        add_latency(10)
        self.assertEqual(self.client.get(url).data["heartbeat_latency_ms"]["p95"], 10)
        add_latency(1000)
        for invalid in (True, False, -1, 120001, "500", None):
            add_latency(invalid)
        two = self.client.get(url).data["heartbeat_latency_ms"]
        self.assertEqual(two, {"samples": 2, "average": 505.0, "p95": 1000})

        for _ in range(18):
            add_latency(20)
        twenty = self.client.get(url).data["heartbeat_latency_ms"]
        self.assertEqual(twenty["samples"], 20)
        self.assertEqual(twenty["p95"], 20)
