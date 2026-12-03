from django.urls import path

from .views import PaymentCapabilitiesView, PaymentIntentView, PaymentWebhookView

urlpatterns = [
    path(
        "capabilities/",
        PaymentCapabilitiesView.as_view(),
        name="payment-capabilities",
    ),
    path(
        "webhooks/<str:provider>/", PaymentWebhookView.as_view(), name="payment-webhook"
    ),
    path("intents/", PaymentIntentView.as_view(), name="payment-intents"),
]
