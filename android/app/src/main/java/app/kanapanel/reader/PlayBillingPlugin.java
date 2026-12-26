package app.kanapanel.reader;

import com.android.billingclient.api.AccountIdentifiers;
import com.android.billingclient.api.BillingClient;
import com.android.billingclient.api.BillingClient.BillingResponseCode;
import com.android.billingclient.api.BillingClient.ProductType;
import com.android.billingclient.api.BillingClientStateListener;
import com.android.billingclient.api.BillingFlowParams;
import com.android.billingclient.api.BillingFlowParams.ProductDetailsParams;
import com.android.billingclient.api.BillingResult;
import com.android.billingclient.api.PendingPurchasesParams;
import com.android.billingclient.api.ProductDetails;
import com.android.billingclient.api.Purchase;
import com.android.billingclient.api.PurchasesUpdatedListener;
import com.android.billingclient.api.QueryProductDetailsParams;
import com.android.billingclient.api.QueryPurchasesParams;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Sells packs of AI conversions through Google Play. It only shows Google's payment sheet and hands over
 * the purchase: the server checks it with Google, adds the conversions and marks the purchase as used.
 * Everything here runs on the main thread, so no two calls overlap.
 */
@CapacitorPlugin(name = "PlayBilling")
public class PlayBillingPlugin extends Plugin implements PurchasesUpdatedListener {

    private static final class Waiting {

        final PluginCall call;
        final Runnable work;

        Waiting(PluginCall call, Runnable work) {
            this.call = call;
            this.work = work;
        }
    }

    private final Map<String, ProductDetails> products = new HashMap<>();
    private final List<Waiting> waiting = new ArrayList<>();
    private BillingClient client;
    /** The call whose payment sheet is open. */
    private PluginCall buying;

    private void onMain(Runnable work) {
        getBridge().executeOnMainThread(work);
    }

    private void whenConnected(PluginCall call, Runnable work) {
        if (client == null) {
            client = BillingClient.newBuilder(getContext())
                .setListener(this)
                .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
                .enableAutoServiceReconnection()
                .build();
        }
        if (client.isReady()) {
            work.run();
            return;
        }
        waiting.add(new Waiting(call, work));
        if (waiting.size() > 1) return; // It is connecting already
        client.startConnection(new BillingClientStateListener() {
            @Override
            public void onBillingSetupFinished(BillingResult result) {
                onMain(() -> stopWaiting(result));
            }

            @Override
            public void onBillingServiceDisconnected() {
                onMain(() ->
                    stopWaiting(BillingResult.newBuilder().setResponseCode(BillingResponseCode.SERVICE_DISCONNECTED).build())
                );
            }
        });
    }

    private void stopWaiting(BillingResult result) {
        List<Waiting> ready = new ArrayList<>(waiting);
        waiting.clear();
        for (Waiting next : ready) {
            if (result.getResponseCode() == BillingResponseCode.OK) next.work.run();
            else fail(next.call, result);
        }
    }

    private void fail(PluginCall call, BillingResult result) {
        String code = switch (result.getResponseCode()) {
            case BillingResponseCode.USER_CANCELED -> "cancelled";
            case BillingResponseCode.ITEM_ALREADY_OWNED -> "owned";
            default -> "failed";
        };
        call.reject("Google Play answered " + result.getResponseCode() + ": " + result.getDebugMessage(), code);
    }

    private JSObject describe(List<Purchase> purchases) {
        JSArray list = new JSArray();
        for (Purchase purchase : purchases) {
            if (purchase.getProducts().isEmpty()) continue;
            list.put(
                new JSObject()
                    .put("sku", purchase.getProducts().get(0))
                    .put("token", purchase.getPurchaseToken())
                    .put("pending", purchase.getPurchaseState() != Purchase.PurchaseState.PURCHASED)
            );
        }
        return new JSObject().put("purchases", list);
    }

    /** The packs that Google Play sells to this reader, with the price in their own money. */
    @PluginMethod
    public void products(PluginCall call) {
        List<QueryProductDetailsParams.Product> wanted = new ArrayList<>();
        try {
            for (Object sku : call.getArray("skus", new JSArray()).toList()) {
                wanted.add(
                    QueryProductDetailsParams.Product.newBuilder().setProductId(String.valueOf(sku)).setProductType(ProductType.INAPP).build()
                );
            }
        } catch (org.json.JSONException err) {
            call.reject("The list of packs could not be read.", "failed");
            return;
        }
        QueryProductDetailsParams params = QueryProductDetailsParams.newBuilder().setProductList(wanted).build();
        onMain(() ->
            whenConnected(call, () ->
                client.queryProductDetailsAsync(params, (result, found) ->
                    onMain(() -> {
                        if (result.getResponseCode() != BillingResponseCode.OK) {
                            fail(call, result);
                            return;
                        }
                        JSArray list = new JSArray();
                        for (ProductDetails product : found.getProductDetailsList()) {
                            ProductDetails.OneTimePurchaseOfferDetails offer = product.getOneTimePurchaseOfferDetails();
                            if (offer == null) continue;
                            products.put(product.getProductId(), product);
                            list.put(new JSObject().put("sku", product.getProductId()).put("price", offer.getFormattedPrice()));
                        }
                        call.resolve(new JSObject().put("products", list));
                    })
                )
            )
        );
    }

    /** Opens Google's payment sheet. `accountId` ties the purchase to the reader, so nobody else can claim it. */
    @PluginMethod
    public void buy(PluginCall call) {
        String sku = call.getString("sku", "");
        String accountId = call.getString("accountId", "");
        onMain(() ->
            whenConnected(call, () -> {
                ProductDetails product = products.get(sku);
                if (product == null || accountId.isEmpty() || buying != null) {
                    call.reject("This pack cannot be bought now.", "failed");
                    return;
                }
                ProductDetailsParams.Builder item = ProductDetailsParams.newBuilder().setProductDetails(product);
                ProductDetails.OneTimePurchaseOfferDetails offer = product.getOneTimePurchaseOfferDetails();
                if (offer != null && offer.getOfferToken() != null) item.setOfferToken(offer.getOfferToken());
                BillingFlowParams params = BillingFlowParams.newBuilder()
                    .setProductDetailsParamsList(List.of(item.build()))
                    .setObfuscatedAccountId(accountId)
                    .build();
                buying = call;
                BillingResult result = client.launchBillingFlow(getActivity(), params);
                if (result.getResponseCode() != BillingResponseCode.OK && buying == call) {
                    buying = null;
                    fail(call, result);
                }
            })
        );
    }

    @Override
    public void onPurchasesUpdated(BillingResult result, List<Purchase> purchases) {
        onMain(() -> {
            PluginCall call = buying;
            buying = null;
            boolean bought = result.getResponseCode() == BillingResponseCode.OK && purchases != null;
            // A payment made later, for example in cash at a shop, arrives without a payment sheet
            if (call == null) {
                if (bought) notifyListeners("purchased", new JSObject());
            } else if (bought) call.resolve(describe(purchases));
            else fail(call, result);
        });
    }

    /** Purchases that the server has not marked as used, for example because the internet stopped. */
    @PluginMethod
    public void unfinished(PluginCall call) {
        QueryPurchasesParams params = QueryPurchasesParams.newBuilder().setProductType(ProductType.INAPP).build();
        onMain(() ->
            whenConnected(call, () ->
                client.queryPurchasesAsync(params, (result, purchases) -> {
                    if (result.getResponseCode() == BillingResponseCode.OK) call.resolve(describe(purchases));
                    else fail(call, result);
                })
            )
        );
    }

    @Override
    protected void handleOnDestroy() {
        if (client != null) client.endConnection();
        client = null;
    }
}
