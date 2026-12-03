"""Exercise matchmaking races using independent PostgreSQL transactions."""

from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from unittest.mock import patch

from django.db import close_old_connections, connection, connections
from django.test import TransactionTestCase

from apps.accounts.models import User
from apps.games.matchmaking import cancel_ticket, queue_player
from apps.games.models import GameTable, MatchmakingTicket, TableSeat
from apps.games.table_rules import CAPABILITIES


class MatchmakingConcurrencyTests(TransactionTestCase):
    def setUp(self):
        if connection.vendor != "postgresql":
            self.skipTest("Requires PostgreSQL advisory and row-level locks.")
        self.players = [
            User.objects.create_user(
                email=f"concurrent-{index}@mdg.local",
                phone=f"+2613400070{index:02d}",
                display_name=f"Concurrent {index}",
            )
            for index in range(1, 5)
        ]

    def race(self, operations):
        barrier = Barrier(len(operations))

        def run(operation):
            close_old_connections()
            try:
                with connection.cursor() as cursor:
                    cursor.execute("SET lock_timeout = '10s'")
                    cursor.execute("SET statement_timeout = '20s'")
                barrier.wait(timeout=10)
                return operation()
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=len(operations)) as executor:
            futures = [executor.submit(run, operation) for operation in operations]
            return [future.result(timeout=30) for future in futures]

    def queue(self, user, game, capacity):
        ticket, created = queue_player(user, game, target_size=capacity)
        return ticket.pk, created

    @patch("apps.games.matchmaking.engine_activity", return_value={})
    def test_simultaneous_entries_create_one_full_table_for_each_game(self, _activity):
        for game in ("poker", "belote", "rami", "domino", "ludo"):
            with self.subTest(game=game):
                capacity = min(CAPABILITIES[game]["players"])
                players = self.players[:capacity]
                self.assertEqual(len(players), capacity)
                results = self.race(
                    [
                        lambda user=user: self.queue(user, game, capacity)
                        for user in players
                    ]
                )
                self.assertEqual(len({ticket_id for ticket_id, _ in results}), capacity)
                tickets = MatchmakingTicket.objects.filter(
                    pk__in=[ticket_id for ticket_id, _ in results]
                )
                self.assertEqual(tickets.filter(status="matched").count(), capacity)
                table_ids = set(tickets.values_list("matched_table_id", flat=True))
                self.assertEqual(len(table_ids), 1)
                table = GameTable.objects.get(pk=table_ids.pop())
                self.assertEqual(table.game_type, game)
                self.assertEqual(table.max_players, capacity)
                seats = TableSeat.objects.filter(table=table)
                self.assertEqual(seats.count(), capacity)
                self.assertEqual(
                    set(seats.values_list("user_id", flat=True)),
                    {player.pk for player in players},
                )
                self.assertEqual(
                    len(set(seats.values_list("seat_index", flat=True))), capacity
                )
                self.assertEqual(GameTable.objects.filter(game_type=game).count(), 1)

    @patch("apps.games.matchmaking.engine_activity", return_value={})
    def test_two_tabs_share_one_pending_ticket(self, _activity):
        user = self.players[0]
        results = self.race(
            [lambda: self.queue(user, "ludo", 2) for _ in range(2)]
        )
        self.assertEqual(results[0][0], results[1][0])
        self.assertEqual(sum(created for _, created in results), 1)
        self.assertEqual(
            MatchmakingTicket.objects.filter(user=user, status="queued").count(), 1
        )
        self.assertFalse(GameTable.objects.exists())

    @patch("apps.games.matchmaking.engine_activity", return_value={})
    def test_cancel_racing_with_match_has_only_consistent_outcomes(self, _activity):
        first, second = self.players[:2]
        pending, _ = queue_player(first, "ludo", target_size=2)

        def cancel():
            return cancel_ticket(first, pending.pk).status

        cancelled_status, (second_id, _) = self.race(
            [cancel, lambda: self.queue(second, "ludo", 2)]
        )
        pending.refresh_from_db()
        other = MatchmakingTicket.objects.get(pk=second_id)
        self.assertEqual(cancelled_status, pending.status)
        if pending.status == "cancelled":
            self.assertEqual(other.status, "queued")
            self.assertIsNone(pending.matched_table_id)
            self.assertFalse(GameTable.objects.exists())
            self.assertFalse(TableSeat.objects.exists())
        else:
            self.assertEqual(pending.status, "matched")
            self.assertEqual(other.status, "matched")
            self.assertIsNotNone(pending.matched_table_id)
            self.assertEqual(pending.matched_table_id, other.matched_table_id)
            self.assertEqual(GameTable.objects.count(), 1)
            self.assertEqual(
                set(
                    TableSeat.objects.filter(
                        table_id=pending.matched_table_id
                    ).values_list("user_id", flat=True)
                ),
                {first.pk, second.pk},
            )
