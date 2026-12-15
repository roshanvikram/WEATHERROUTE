"""A small, dependency-free (NumPy) neural network library.

Fully connected networks trained with mini-batch Adam, L2 weight decay and early stopping on a validation
set (the best weights are restored). Output heads: linear (MSE), sigmoid (binary cross-entropy) and softmax
(categorical cross-entropy). For each of those pairs the output-layer gradient is simply (prediction - target),
which keeps back-propagation short and exact. `input_gradient` gives d(output)/d(input) for saliency maps.
"""
from __future__ import annotations

import time
from dataclasses import dataclass, field

import numpy as np

_ACT = {
    "relu": (lambda z: np.maximum(z, 0.0), lambda z, a: (z > 0).astype(z.dtype)),
    "tanh": (np.tanh, lambda z, a: 1.0 - a * a),
    "linear": (lambda z: z, lambda z, a: np.ones_like(z)),
}


def _sigmoid(z):
    return 1.0 / (1.0 + np.exp(-np.clip(z, -40, 40)))


def _softmax(z):
    z = z - z.max(axis=1, keepdims=True)
    e = np.exp(z)
    return e / e.sum(axis=1, keepdims=True)


@dataclass
class TrainReport:
    epochs: int = 0
    best_epoch: int = 0
    train_loss: list = field(default_factory=list)
    val_loss: list = field(default_factory=list)
    seconds: float = 0.0


class MLP:
    """Fully connected network. `activations` gives one hidden activation per hidden layer."""

    def __init__(self, sizes: list[int], *, head: str = "linear", activations: list[str] | None = None,
                 l2: float = 1e-4, seed: int = 0):
        if head not in ("linear", "sigmoid", "softmax"):
            raise ValueError("head must be linear, sigmoid or softmax")
        self.sizes, self.head, self.l2 = list(sizes), head, l2
        n_hidden = len(sizes) - 2
        self.activations = activations or ["relu"] * n_hidden
        if len(self.activations) != n_hidden:
            raise ValueError("one activation per hidden layer")
        rng = np.random.default_rng(seed)
        self.W, self.b = [], []
        for i, (fan_in, fan_out) in enumerate(zip(sizes[:-1], sizes[1:])):
            act = self.activations[i] if i < n_hidden else "linear"
            scale = np.sqrt(2.0 / fan_in) if act == "relu" else np.sqrt(1.0 / fan_in)   # He / LeCun init
            self.W.append(rng.normal(0.0, scale, (fan_in, fan_out)))
            self.b.append(np.zeros(fan_out))
        self.report = TrainReport()

    @property
    def n_params(self) -> int:
        return int(sum(w.size + b.size for w, b in zip(self.W, self.b)))

    # ---- forward / backward ----
    def _forward(self, X):
        zs, acts = [], [X]
        a = X
        last = len(self.W) - 1
        for i, (W, b) in enumerate(zip(self.W, self.b)):
            z = a @ W + b
            zs.append(z)
            if i < last:
                a = _ACT[self.activations[i]][0](z)
            elif self.head == "sigmoid":
                a = _sigmoid(z)
            elif self.head == "softmax":
                a = _softmax(z)
            else:
                a = z
            acts.append(a)
        return zs, acts

    def predict(self, X) -> np.ndarray:
        return self._forward(np.asarray(X, dtype=float))[1][-1]

    def hidden(self, X, layer: int) -> np.ndarray:
        """Activations after hidden layer `layer` (0-based) — e.g. an autoencoder's bottleneck."""
        return self._forward(np.asarray(X, dtype=float))[1][layer + 1]

    def loss(self, X, Y) -> float:
        P = self.predict(X)
        if self.head == "linear":
            return float(np.mean((P - Y) ** 2))
        P = np.clip(P, 1e-9, 1 - 1e-9)
        if self.head == "sigmoid":
            return float(-np.mean(Y * np.log(P) + (1 - Y) * np.log(1 - P)))
        return float(-np.mean(np.sum(Y * np.log(P), axis=1)))

    def _grads(self, X, Y):
        zs, acts = self._forward(X)
        n = X.shape[0]
        delta = (acts[-1] - Y) / n
        if self.head == "linear":
            delta = 2 * delta / Y.shape[1]   # d/dP of mean squared error over outputs
        gW, gb = [None] * len(self.W), [None] * len(self.W)
        for i in range(len(self.W) - 1, -1, -1):
            gW[i] = acts[i].T @ delta + self.l2 * self.W[i]
            gb[i] = delta.sum(axis=0)
            if i > 0:
                fn, dfn = _ACT[self.activations[i - 1]]
                delta = (delta @ self.W[i].T) * dfn(zs[i - 1], acts[i])
        return gW, gb

    def input_gradient(self, X, output_index: int = 0) -> np.ndarray:
        """d output[:, output_index] / d X, per sample (pre-head logit for sigmoid/softmax heads)."""
        X = np.asarray(X, dtype=float)
        zs, acts = self._forward(X)
        delta = np.zeros((X.shape[0], self.sizes[-1]))
        delta[:, output_index] = 1.0
        for i in range(len(self.W) - 1, -1, -1):
            delta = delta @ self.W[i].T
            if i > 0:
                delta = delta * _ACT[self.activations[i - 1]][1](zs[i - 1], acts[i])
        return delta

    # ---- training ----
    def fit(self, X, Y, X_val=None, Y_val=None, *, epochs: int = 200, lr: float = 3e-3, batch: int = 64,
            patience: int = 25, seed: int = 0) -> TrainReport:
        X, Y = np.asarray(X, float), np.asarray(Y, float)
        if Y.ndim == 1:
            Y = Y[:, None]
        has_val = X_val is not None and len(X_val) > 0
        if has_val:
            X_val, Y_val = np.asarray(X_val, float), np.asarray(Y_val, float)
            if Y_val.ndim == 1:
                Y_val = Y_val[:, None]
        rng = np.random.default_rng(seed)
        mW = [np.zeros_like(w) for w in self.W]; vW = [np.zeros_like(w) for w in self.W]
        mb = [np.zeros_like(b) for b in self.b]; vb = [np.zeros_like(b) for b in self.b]
        b1, b2, eps, step = 0.9, 0.999, 1e-8, 0
        best, best_state, wait = np.inf, None, 0
        rep = TrainReport()
        started = time.perf_counter()
        for epoch in range(epochs):
            order = rng.permutation(len(X))
            for s in range(0, len(X), batch):
                idx = order[s:s + batch]
                gW, gb = self._grads(X[idx], Y[idx])
                step += 1
                for i in range(len(self.W)):
                    mW[i] = b1 * mW[i] + (1 - b1) * gW[i]; vW[i] = b2 * vW[i] + (1 - b2) * gW[i] ** 2
                    mb[i] = b1 * mb[i] + (1 - b1) * gb[i]; vb[i] = b2 * vb[i] + (1 - b2) * gb[i] ** 2
                    c1, c2 = 1 - b1 ** step, 1 - b2 ** step
                    self.W[i] -= lr * (mW[i] / c1) / (np.sqrt(vW[i] / c2) + eps)
                    self.b[i] -= lr * (mb[i] / c1) / (np.sqrt(vb[i] / c2) + eps)
            tl = self.loss(X, Y)
            rep.train_loss.append(round(tl, 6))
            monitor = tl
            if has_val:
                monitor = self.loss(X_val, Y_val)
                rep.val_loss.append(round(monitor, 6))
            if monitor < best - 1e-7:
                best, wait, rep.best_epoch = monitor, 0, epoch + 1
                best_state = ([w.copy() for w in self.W], [b.copy() for b in self.b])
            else:
                wait += 1
                if wait >= patience:
                    break
        if best_state is not None:
            self.W, self.b = best_state
        rep.epochs = len(rep.train_loss)
        rep.seconds = round(time.perf_counter() - started, 3)
        self.report = rep
        return rep


class Standardizer:
    def fit(self, X):
        X = np.asarray(X, float)
        self.mu = X.mean(axis=0)
        self.sd = X.std(axis=0)
        self.sd[self.sd < 1e-9] = 1.0
        return self

    def transform(self, X):
        return (np.asarray(X, float) - self.mu) / self.sd


def kmeans(X, k: int, *, seed: int = 0, iters: int = 100):
    """k-means++ initialisation + Lloyd iterations. Returns (centroids, labels)."""
    X = np.asarray(X, float)
    rng = np.random.default_rng(seed)
    k = max(1, min(k, len(X)))
    centroids = [X[rng.integers(len(X))]]
    for _ in range(1, k):
        d2 = np.min(((X[:, None, :] - np.array(centroids)[None]) ** 2).sum(-1), axis=1)
        total = d2.sum()
        centroids.append(X[rng.choice(len(X), p=d2 / total)] if total > 0 else X[rng.integers(len(X))])
    C = np.array(centroids)
    labels = np.zeros(len(X), dtype=int)
    for _ in range(iters):
        new = np.argmin(((X[:, None, :] - C[None]) ** 2).sum(-1), axis=1)
        if _ > 0 and np.array_equal(new, labels):
            break
        labels = new
        for j in range(k):
            if np.any(labels == j):
                C[j] = X[labels == j].mean(axis=0)
    return C, labels
